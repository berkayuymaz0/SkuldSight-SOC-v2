import { describe, expect, it } from 'vitest';

import {
  buildUsomIndexFetchUrl,
  normalizeUsomItem,
  USOM_INDEX_FETCH_MAX,
} from './usom-fetch';
import { USOM_INDEX_URL } from '@/shared/news-sources';

describe('buildUsomIndexFetchUrl', () => {
  it('requests only the first page with a bounded per-page size', () => {
    const url = new URL(buildUsomIndexFetchUrl());
    expect(url.origin + url.pathname).toBe(USOM_INDEX_URL);
    expect(url.searchParams.get('page')).toBe('1');
    expect(url.searchParams.get('per-page')).toBe(String(USOM_INDEX_FETCH_MAX));
  });
});

describe('normalizeUsomItem', () => {
  it('accepts valid slug and trims fields', () => {
    const item = normalizeUsomItem({
      id: 7,
      slug: 'tr-26-0007',
      title: ' Alert ',
      desc: 'Body',
      date: '2026-07-18',
      language: 'tr',
      active: true,
      tags: '["phishing"]',
    });
    expect(item).toMatchObject({
      id: 7,
      slug: 'tr-26-0007',
      title: 'Alert',
      tags: ['phishing'],
    });
  });
});
