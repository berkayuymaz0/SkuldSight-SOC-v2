// Kapalı shadow root kapları — chip ve panel sayfanın DOM'undan izole.
//
// The page under investigation may be hostile (phishing, paste sites). In the
// light DOM it could read scan results, rewrite a "malicious" verdict to
// "clean" with a MutationObserver, or restyle/hide the UI with its own CSS.
// A closed shadow root is unreachable from page script (no `host.shadowRoot`),
// document-level observers and queries do not cross it, and page selectors do
// not apply inside. Residual: the page can still remove or cover the host —
// "Open in SkuldSight" stays the authoritative view.

import tokensCss from '../../public/styles/tokens.css?inline';
import contentCss from '../../public/styles/content.css?inline';

export const UI_HOST_ATTR = 'data-vt-ui-host';
const LAYER_CLASS = 'vt-ui-layer';

/**
 * Same files the manifest injects globally (single source). `:root` tokens are
 * re-scoped to the inner layer so a page rule on the host element cannot
 * override them by inheritance; `all: initial` cuts inherited page styles.
 */
export function buildShadowCss(tokens: string, content: string): string {
  return `${tokens}\n${content}`.replace(/:root\b/g, `.${LAYER_CLASS}`) +
    `\n.${LAYER_CLASS} { all: initial; }\n`;
}

const SHADOW_CSS = buildShadowCss(tokensCss, contentCss);

let sharedSheet: CSSStyleSheet | null = null;

function applyStyles(root: ShadowRoot): void {
  // Constructable sheets are not subject to the page's style-src CSP.
  if (typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in root) {
    try {
      if (!sharedSheet) {
        sharedSheet = new CSSStyleSheet();
        sharedSheet.replaceSync(SHADOW_CSS);
      }
      root.adoptedStyleSheets = [sharedSheet];
      return;
    } catch {
      sharedSheet = null; // fall through to <style>
    }
  }
  const style = document.createElement('style');
  style.textContent = SHADOW_CSS;
  root.appendChild(style);
}

const hostOf = new WeakMap<Element, HTMLElement>();
const rootOf = new WeakMap<HTMLElement, ShadowRoot>();

/**
 * Mount `element` inside a new closed shadow host appended to <html>. `ownAttr`
 * is mirrored on the host: events from inside are retargeted to the host, so
 * existing `closest('[data-vt-…]')` ownership checks keep working.
 */
export function mountIsolated<T extends HTMLElement>(element: T, ownAttr: string): T {
  const host = document.createElement('div');
  host.setAttribute(ownAttr, '1');
  host.setAttribute(UI_HOST_ATTR, '1');
  const root = host.attachShadow({ mode: 'closed' });
  applyStyles(root);
  const layer = document.createElement('div');
  layer.className = LAYER_CLASS;
  layer.appendChild(element);
  root.appendChild(layer);
  hostOf.set(element, host);
  rootOf.set(host, root);
  document.documentElement.appendChild(host);
  return element;
}

/** Remove the isolated host that carries `element` (or the element itself). */
export function unmountIsolated(element: Element): void {
  const host = hostOf.get(element);
  if (host) {
    host.remove();
    hostOf.delete(element);
    return;
  }
  element.remove();
}

/** Tests only — closed roots are otherwise unreachable by design. */
export function isolatedRootForTests(element: Element): ShadowRoot | undefined {
  const host = hostOf.get(element);
  return host ? rootOf.get(host) : undefined;
}
