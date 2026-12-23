/** @vitest-environment happy-dom */
// Sayfa içi gözlem hattı: düğüm limiti sonrası devam, attribute ile açılan içerik,
// SPA gezinmesinde liste kapısı, sürekli mutasyonda maxWait.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeHighlight extends Set<Range> {}

/** Elements whose text counts as "on screen"; null = everything visible. */
let visibleRoots: Set<Element> | null = null;

vi.mock('@/content/badge-visibility', () => ({
  isTextNodeInViewport: (t: Text) =>
    !visibleRoots || [...visibleRoots].some(el => el.contains(t)),
  estimateVisibleCharWindow: () => null,
  isDomRangeInViewport: () => true,
  isRectInViewport: () => true,
  isPointInViewport: () => true,
  isRectVisibleInClipAncestors: () => true,
}));

async function load() {
  const { cs } = await import('@/content/state');
  const observe = await import('@/content/observe');
  const scan = await import('@/content/observe-scan');
  const marks = await import('@/content/highlight/marks');
  cs.contentIocBadgesEnabled = true;
  return { cs, observe, scan, marks };
}

function addRows(parent: Element, n: number, text: (i: number) => string): void {
  for (let i = 0; i < n; i++) {
    const d = document.createElement('div');
    d.textContent = text(i);
    parent.appendChild(d);
  }
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal('Highlight', FakeHighlight);
  vi.stubGlobal('CSS', { highlights: new Map() });
  visibleRoots = null;
  document.body.replaceChildren();
});

afterEach(async () => {
  const { stopDomainObserver } = await import('@/content/observe');
  stopDomainObserver();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('content observe pipeline', () => {
  it('resumes the initial viewport pass after the 400 text-node limit', async () => {
    addRows(document.body, 500, i => `host evil-${i}.com seen`);
    const { cs, observe } = await load();
    observe.startDomainObserver();
    expect(cs.iocMarks).toHaveLength(400);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(cs.iocMarks).toHaveLength(500);
  });

  it('finishes a large inserted subtree instead of rescanning the first 400 nodes forever', async () => {
    const { cs, observe, scan } = await load();
    observe.startDomainObserver();
    const spy = vi.spyOn(scan, 'processVisibleTextIocs');
    const box = document.createElement('section');
    addRows(box, 450, i => `ip 8.8.${Math.floor(i / 250)}.${i % 250} seen`);
    document.body.appendChild(box);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(cs.iocMarks).toHaveLength(450);
    // Old behaviour: ~83 passes per 10 s, forever.
    expect(spy.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('rescans a scanned node that is removed and re-inserted', async () => {
    addRows(document.body, 1, () => 'see evil-moved.com here');
    const { cs, observe } = await load();
    observe.startDomainObserver();
    expect(cs.iocMarks).toHaveLength(1);
    const row = document.body.firstElementChild!;
    row.remove();
    await vi.advanceTimersByTimeAsync(500);
    expect(cs.iocMarks).toHaveLength(0);
    document.body.appendChild(row);
    await vi.advanceTimersByTimeAsync(500);
    expect(cs.iocMarks).toHaveLength(1);
  });

  it('drops marks whose snapshot no longer matches (indexed path)', async () => {
    const { cs, marks } = await load();
    const text = document.createTextNode('a.io b.io');
    document.body.appendChild(text);
    marks.addMark({ textNode: text, start: 0, end: 4, kind: 'domain', value: 'a.io', snapshot: 'old' });
    const fresh = marks.addMark({ textNode: text, start: 5, end: 9, kind: 'domain', value: 'b.io', snapshot: 'new' });
    marks.removeStaleMarksForTextNode(text, 'new');
    expect(cs.iocMarks).toEqual([fresh]);
  });

  it('scans text revealed by a class toggle (no node insertion)', async () => {
    const shown = document.createElement('main');
    const panel = document.createElement('div');
    panel.className = 'collapsed';
    addRows(panel, 1, () => 'hidden evil-revealed.com');
    document.body.append(shown, panel);
    visibleRoots = new Set([shown]);
    const { cs, observe } = await load();
    observe.startDomainObserver();
    expect(cs.iocMarks).toHaveLength(0);
    visibleRoots.add(panel);
    panel.className = 'expanded';
    await vi.advanceTimersByTimeAsync(1_000);
    expect(cs.iocMarks.map(m => m.value)).toEqual(['evil-revealed.com']);
  });

  it('does not let continuous attribute churn postpone the scan forever', async () => {
    const { cs, observe } = await load();
    observe.startDomainObserver();
    const ticker = document.createElement('div');
    document.body.appendChild(ticker);
    addRows(document.body, 1, () => 'late evil-late.com');
    let frame = 0;
    const churn = setInterval(() => {
      ticker.style.transform = `translateX(${++frame}px)`;
    }, 16);
    await vi.advanceTimersByTimeAsync(2_000);
    clearInterval(churn);
    expect(cs.iocMarks.map(m => m.value)).toContain('evil-late.com');
  });
});

describe('SPA navigation gate', () => {
  it('starts marking when an in-page navigation enters a whitelisted path', async () => {
    const nav = new EventTarget();
    vi.stubGlobal('navigation', nav);
    history.replaceState(null, '', '/home');
    addRows(document.body, 1, () => 'see evil-spa.com');
    const { cs, observe } = await load();
    cs.contentIocListMode = 'whitelist';
    cs.whitelistRules.splice(0, cs.whitelistRules.length, '/allowed');
    observe.registerContentUiListeners();
    observe.applyContentIocSettings();
    expect(cs.observer).toBeNull();
    // Page-world pushState: our isolated-world wrapper would never see it.
    history.pushState(null, '', '/allowed/page');
    nav.dispatchEvent(new Event('currententrychange'));
    expect(cs.observer).not.toBeNull();
    expect(cs.iocMarks.map(m => m.value)).toEqual(['evil-spa.com']);
    history.pushState(null, '', '/elsewhere');
    nav.dispatchEvent(new Event('currententrychange'));
    expect(cs.observer).toBeNull();
    expect(cs.iocMarks).toHaveLength(0);
  });
});
