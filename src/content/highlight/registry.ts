// CSS Custom Highlight API registry for non-destructive IoC marking.

export type IocMarkState = 'common' | 'pending' | 'clean' | 'suspicious' | 'malicious' | 'unknown';

export const IOC_MARK_STATES: readonly IocMarkState[] = [
  'common',
  'pending',
  'clean',
  'suspicious',
  'malicious',
  'unknown',
] as const;

/** True when CSS.highlights is available in this browser. */
export const supportsHighlightApi =
  typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';

const highlightByState = new Map<IocMarkState, Highlight>();

function highlightName(state: IocMarkState): string {
  return `vt-ioc-${state}`;
}

/** Create and register one Highlight per IoC mark state (idempotent). */
export function ensureHighlights(): void {
  if (!supportsHighlightApi) {
    return;
  }
  for (let i = 0; i < IOC_MARK_STATES.length; i++) {
    const state = IOC_MARK_STATES[i]!;
    if (highlightByState.has(state)) {
      continue;
    }
    const highlight = new Highlight();
    highlightByState.set(state, highlight);
    CSS.highlights.set(highlightName(state), highlight);
  }
}

/** Return the Highlight for a state, creating registry entries if needed. */
export function getHighlightForState(state: IocMarkState): Highlight | null {
  if (!supportsHighlightApi) {
    return null;
  }
  ensureHighlights();
  return highlightByState.get(state) ?? null;
}

/** Clear every registered highlight range (does not unregister names). */
export function clearAllHighlights(): void {
  for (const highlight of highlightByState.values()) {
    highlight.clear();
  }
}

/** Tear down registry entries (used when disabling content IoC marking). */
export function disposeHighlights(): void {
  if (!supportsHighlightApi) {
    highlightByState.clear();
    return;
  }
  for (let i = 0; i < IOC_MARK_STATES.length; i++) {
    const state = IOC_MARK_STATES[i]!;
    try {
      CSS.highlights.delete(highlightName(state));
    } catch {
      // Registry may already be gone (page unload).
    }
  }
  highlightByState.clear();
}
