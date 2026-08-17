// Haber cache sanitization birim testleri.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { setItem, getItem } = vi.hoisted(() => ({
  setItem: vi.fn(async () => undefined),
  getItem: vi.fn(async () => null as unknown),
}));

vi.mock('@/services/storage', () => ({
  localStorage: {
    setItem,
    getItem,
  },
}));

import { readSanitizedNewsCache, sanitizeFeedItems } from './storage';

describe('sanitizeFeedItems', () => {
  it('returns empty array for non-arrays', () => {
    expect(sanitizeFeedItems(null)).toEqual([]);
    expect(sanitizeFeedItems({})).toEqual([]);
  });

  it('keeps valid items and drops invalid ones', () => {
    const items = sanitizeFeedItems([
      {
        title: 'OK',
        link: 'https://example.com',
        pubDate: '2026-01-01',
        source: 'Test',
        category: 'research',
      },
      { title: 123, link: false },
      'not-an-object',
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe('OK');
    expect(items[0]?.category).toBe('research');
  });

  it('drops items with empty title or link', () => {
    const items = sanitizeFeedItems([
      { title: '', link: 'https://example.com', pubDate: '', source: 'S' },
      { title: 'OK', link: '', pubDate: '', source: 'S' },
      { title: '  ', link: 'https://example.com', pubDate: '', source: 'S' },
      { title: 'Kept', link: 'https://example.com/kept', pubDate: '', source: 'S' },
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe('Kept');
  });
});

describe('readSanitizedNewsCache', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('clears cache when raw value is not an array', async () => {
    getItem.mockResolvedValueOnce({ bad: true });
    const items = await readSanitizedNewsCache();
    expect(items).toEqual([]);
    expect(setItem).toHaveBeenCalled();
  });

  it('clears cache when all items fail schema', async () => {
    getItem.mockResolvedValueOnce([1, 2, 'x']);
    const items = await readSanitizedNewsCache();
    expect(items).toEqual([]);
    expect(setItem).toHaveBeenCalled();
  });

  it('returns sanitized items without clearing on partial success', async () => {
    getItem.mockResolvedValueOnce([
      { title: 'A', link: 'https://a.example', pubDate: '', source: 'S' },
      null,
    ]);
    const items = await readSanitizedNewsCache();
    expect(items).toHaveLength(1);
    expect(setItem).not.toHaveBeenCalled();
  });
});
