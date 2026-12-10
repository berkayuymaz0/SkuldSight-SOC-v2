import { describe, expect, it } from 'vitest';

import { NEWS_SEARCH_DEBOUNCE_MS } from './news-search-ui';

describe('news search debounce', () => {
  it('keeps typing debounce in the 120–150ms band', () => {
    expect(NEWS_SEARCH_DEBOUNCE_MS).toBeGreaterThanOrEqual(120);
    expect(NEWS_SEARCH_DEBOUNCE_MS).toBeLessThanOrEqual(150);
  });
});
