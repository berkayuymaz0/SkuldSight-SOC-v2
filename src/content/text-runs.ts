// Yan yana metin düğümlerini okuyucunun gördüğü gibi tek metin olarak birleştirir.
//
// Page collection and on-page marking share these rules: `evil<b>[.]</b>example.org` must
// never be read as `example.org`.

import { isSkippedTextParent } from '@/content/content-scan';
import { isInsideOwnVtDecoration } from '@/content/own-ui';
import { textMayContainIoc } from '@/shared/page-ioc';
import { mayContainCve } from '@/shared/vulns';

export interface TextRun {
  text: string;
  /** The nodes in order; `at` is where each one starts in `text`. */
  parts: Array<{ node: Text; at: number }>;
  /** More text follows on this side, but the walk stopped: an IoC at that edge may be incomplete. */
  cutStart?: boolean;
  cutEnd?: boolean;
}

/** Inline by default, but they still separate the text around them (`8.8.8.8<sup>1</sup>`). */
const SEPARATORS = new Set(['br', 'sup', 'sub', 'img', 'svg', 'canvas', 'video', 'audio', 'iframe', 'object', 'embed']);

/** `li::after { content: ", " }`: the reader sees a separator that is not in the text. */
function hasGeneratedText(el: Element): boolean {
  return ['::before', '::after'].some((pseudo) => {
    const { content } = getComputedStyle(el, pseudo);
    return !!content && !['none', 'normal', '""'].includes(content);
  });
}

/** True when the reader sees no gap or line break at the element's edges. */
function isSeamless(el: Element): boolean {
  if (SEPARATORS.has(el.localName)) {
    return false;
  }
  const style = getComputedStyle(el);
  return (
    style.display === 'inline' &&
    [style.marginLeft, style.marginRight, style.paddingLeft, style.paddingRight].every(
      (gap) => !(Number.parseFloat(gap) > 0),
    ) &&
    !hasGeneratedText(el)
  );
}

/** Whether two text nodes read as one word; `between` holds the elements opened after `last`. */
function readsOn(last: Text, between: readonly Element[], next: Text): boolean {
  for (let el = last.parentElement; el && !el.contains(next); el = el.parentElement) {
    if (!isSeamless(el)) {
      return false;
    }
  }
  return between.every(isSeamless);
}

/** No whitespace where the two meet (cheap, no layout or style work). */
export function textsTouch(left: string, right: string): boolean {
  return !/\s$/.test(left) && !/^\s/.test(right);
}

function isUnreadable(node: Text): boolean {
  return !node.data.trim() || !node.parentElement || isSkippedTextParent(node.parentElement);
}

/** The caller paused and the page removed the place where the walk stood. */
export class TextWalkInterrupted extends Error {}

/**
 * All text of `scope` and its open shadow roots, joined up to about `maxChars` per run.
 * Throws `TextWalkInterrupted` when it cannot go on; the walker would just report the end.
 */
export function* textRuns(scope: Node, maxChars: number): Generator<TextRun> {
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let run: TextRun = { text: '', parts: [] };
  let last: Text | null = null;
  let between: Element[] = [];
  const checkPlace = (): void => {
    if (!walker.currentNode.isConnected) {
      throw new TextWalkInterrupted();
    }
  };
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node instanceof Element) {
      if (node.shadowRoot && !isInsideOwnVtDecoration(node)) {
        yield run;
        checkPlace();
        run = { text: '', parts: [] };
        last = null;
        yield* textRuns(node.shadowRoot, maxChars);
        checkPlace();
      } else if (last) {
        between.push(node);
      }
      continue;
    }
    if (!(node instanceof Text)) {
      continue;
    }
    const skipped = isUnreadable(node);
    const joins =
      !skipped &&
      last !== null &&
      run.text.length < maxChars &&
      textsTouch(run.text, node.data) &&
      readsOn(last, between, node);
    if (!joins) {
      if (run.text) {
        yield run;
        checkPlace();
      }
      run = { text: '', parts: [] };
    }
    if (!skipped) {
      run.parts.push({ node, at: run.text.length });
      run.text += node.data;
    }
    last = skipped ? null : node;
    between = [];
  }
  if (run.text) {
    yield run;
  }
}

/** Text rarely reads on across these, so the page-wide search for split IoCs stops there. */
const BLOCKS = new Set([
  'p', 'div', 'li', 'ul', 'ol', 'dl', 'dt', 'dd', 'td', 'th', 'tr', 'tbody', 'thead', 'table',
  'section', 'article', 'aside', 'header', 'footer', 'main', 'nav', 'pre', 'blockquote',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
]);

/** Limits per direction for `runAround`; one IoC rarely spans more. */
const MAX_NEIGHBOURS = 24;
const MAX_NEIGHBOUR_CHARS = 2_048;
const MAX_ELEMENTS_BETWEEN = 24;

interface Neighbour {
  node: Text;
  between: Element[];
}

/** Next readable text node before/after `node` that touches it, without checking styles. */
function touchingNeighbours(node: Text, backwards: boolean, quick: boolean, max = MAX_NEIGHBOURS): { found: Neighbour[]; cut: boolean } {
  const found: Neighbour[] = [];
  if (backwards ? /^\s/.test(node.data) : /\s$/.test(node.data)) {
    return { found, cut: false };
  }
  const walker = document.createTreeWalker(
    node.getRootNode(),
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
  );
  walker.currentNode = node;
  let edge = node;
  let between: Element[] = [];
  let chars = 0;
  for (;;) {
    const next = backwards ? walker.previousNode() : walker.nextNode();
    if (!next) {
      return { found, cut: false };
    }
    if (next instanceof Element) {
      if (quick && BLOCKS.has(next.localName)) {
        return { found, cut: false };
      }
      if (next.shadowRoot || SEPARATORS.has(next.localName) || between.length >= MAX_ELEMENTS_BETWEEN) {
        return { found, cut: false };
      }
      between.push(next);
      continue;
    }
    if (!(next instanceof Text)) {
      return { found, cut: false };
    }
    const touches = backwards ? textsTouch(next.data, edge.data) : textsTouch(edge.data, next.data);
    if (!touches || isUnreadable(next)) {
      return { found, cut: false };
    }
    chars += next.data.length;
    if (found.length >= max || chars > MAX_NEIGHBOUR_CHARS) {
      return { found, cut: true };
    }
    found.push({ node: next, between });
    edge = next;
    between = [];
  }
}

/** Cheap first question before `runAround`: does any text touch this node without a gap? */
export function touchesText(node: Text): boolean {
  return [true, false].some((backwards) => {
    const { found, cut } = touchingNeighbours(node, backwards, true, 0);
    return cut || found.length > 0;
  });
}

/**
 * The run that `node` belongs to. Styles are read only when the joined text could hold an IoC.
 * `quick` stops at block elements unseen: thousands of table cells touch without whitespace.
 */
export function runAround(node: Text, quick = false): TextRun {
  const before = touchingNeighbours(node, true, quick);
  const after = touchingNeighbours(node, false, quick);
  const nodes = [node];
  let cutStart = before.cut;
  let cutEnd = after.cut;
  const raw =
    before.found.map((n) => n.node.data).reverse().join('') +
    node.data +
    after.found.map((n) => n.node.data).join('');
  if (raw.length > node.data.length && (textMayContainIoc(raw) || mayContainCve(raw))) {
    for (const { node: previous, between } of before.found) {
      if (!readsOn(previous, between, nodes[0]!)) {
        cutStart = false;
        break;
      }
      nodes.unshift(previous);
    }
    for (const { node: next, between } of after.found) {
      if (!readsOn(nodes[nodes.length - 1]!, between, next)) {
        cutEnd = false;
        break;
      }
      nodes.push(next);
    }
  }
  const run: TextRun = { text: '', parts: [], cutStart, cutEnd };
  for (const part of nodes) {
    run.parts.push({ node: part, at: run.text.length });
    run.text += part.data;
  }
  return run;
}

/** First text node after `from` in document order (`backwards`: before it), near by. */
export function nearestText(from: Node, backwards: boolean): Text | null {
  const walker = document.createTreeWalker(
    from.getRootNode(),
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
  );
  walker.currentNode = from;
  for (let i = 0; i <= MAX_ELEMENTS_BETWEEN; i++) {
    const next = backwards ? walker.previousNode() : walker.nextNode();
    if (!next || next instanceof Text) {
      return next;
    }
  }
  return null;
}
