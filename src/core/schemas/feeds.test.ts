import { describe, expect, it } from 'vitest';

import {
  feedItemSchema,
  NEWS_SUMMARY_MAX_CHARS,
  newsFeedResponseSchema,
  toNewsFeedResponse,
} from '@/core/schemas/feeds';

describe('feedItemSchema', () => {
  it('requires non-empty title and link', () => {
    expect(feedItemSchema.safeParse({ title: '', link: 'https://a.example' }).success).toBe(false);
    expect(feedItemSchema.safeParse({ title: 'A', link: '' }).success).toBe(false);
    expect(
      feedItemSchema.safeParse({
        title: 'A',
        link: 'https://a.example',
      }).success,
    ).toBe(true);
  });

  it('caps summary at NEWS_SUMMARY_MAX_CHARS', () => {
    const ok = 'x'.repeat(NEWS_SUMMARY_MAX_CHARS);
    const tooLong = 'x'.repeat(NEWS_SUMMARY_MAX_CHARS + 1);
    expect(
      feedItemSchema.safeParse({
        title: 'A',
        link: 'https://a.example',
        summary: ok,
      }).success,
    ).toBe(true);
    expect(
      feedItemSchema.safeParse({
        title: 'A',
        link: 'https://a.example',
        summary: tooLong,
      }).success,
    ).toBe(false);
  });
});

describe('newsFeedResponseSchema', () => {
  it('requires items, fetchedAt, and cached', () => {
    expect(newsFeedResponseSchema.safeParse({ ok: true }).success).toBe(false);
    expect(
      newsFeedResponseSchema.safeParse({
        ok: true,
        items: [],
        fetchedAt: 1,
        cached: true,
      }).success,
    ).toBe(true);
  });

  it('does not accept error field as part of the contract', () => {
    const parsed = newsFeedResponseSchema.safeParse({
      ok: true,
      items: [],
      fetchedAt: 1,
      cached: false,
      error: 'nope',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect('error' in parsed.data).toBe(false);
    }
  });
});

describe('toNewsFeedResponse', () => {
  it('salvages valid items from a loose payload', () => {
    const payload = toNewsFeedResponse({
      ok: true,
      items: [
        { title: 'Keep', link: 'https://keep.example' },
        { title: '', link: 'https://drop.example' },
      ],
      fetchedAt: 42,
      cached: false,
      extra: true,
    });
    expect(payload.items).toHaveLength(1);
    expect(payload.items[0]?.title).toBe('Keep');
    expect(payload.fetchedAt).toBe(42);
  });
});
