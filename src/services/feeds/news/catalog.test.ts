import { describe, expect, it } from 'vitest';

import {
  defaultCatalogOrder,
  defaultEnabledSourceIds,
  getCatalogSourceById,
  getCatalogSourceByUrl,
  NEWS_SOURCE_CATALOG,
  newsSourceAllowedOrigins,
} from '@/shared/news-sources';

describe('news catalog', () => {
  it('has unique ids and https urls', () => {
    const ids = new Set<string>();
    for (const source of NEWS_SOURCE_CATALOG) {
      expect(source.id.length).toBeGreaterThan(0);
      expect(ids.has(source.id)).toBe(false);
      ids.add(source.id);
      expect(source.url.startsWith('https://')).toBe(true);
    }
  });

  it('resolves source by url with trailing slash normalization', () => {
    const source = getCatalogSourceByUrl('https://www.bleepingcomputer.com/feed');
    expect(source?.id).toBe('bleepingcomputer');
  });

  it('returns default enabled ids from catalog flags', () => {
    const enabled = defaultEnabledSourceIds();
    expect(enabled.length).toBeGreaterThan(0);
    for (const id of enabled) {
      expect(getCatalogSourceById(id)?.defaultEnabled).toBe(true);
    }
  });

  it('default order includes all catalog entries', () => {
    expect(defaultCatalogOrder().length).toBe(NEWS_SOURCE_CATALOG.length);
  });

  it('allowed origins include www and apex pairs for redirect safety', () => {
    const origins = newsSourceAllowedOrigins();
    expect(origins).toContain('https://www.bleepingcomputer.com');
    expect(origins).toContain('https://bleepingcomputer.com');
  });

  it('does not invent www variants for subdomain feeds', () => {
    const origins = newsSourceAllowedOrigins();
    expect(origins).toContain('https://feeds.feedburner.com');
    expect(origins).not.toContain('https://www.feeds.feedburner.com');
    expect(origins).not.toContain('https://www.blog.rapid7.com');
    expect(origins).not.toContain('https://www.unit42.paloaltonetworks.com');
  });

  it('includes USOM as government non-rss catalog source', () => {
    const usom = getCatalogSourceById('usom');
    expect(usom?.kind).toBe('usom');
    expect(usom?.category).toBe('government');
    expect(usom?.defaultEnabled).toBe(true);
    expect(defaultEnabledSourceIds()).toContain('usom');
  });
});
