import { describe, expect, it } from 'vitest';

import {
  defaultNewsSourcePrefs,
  resolveActiveNewsSources,
  sanitizeNewsSourcePrefs,
  NEWS_SOURCE_CATALOG,
} from '@/shared/news-sources';

describe('news source preferences', () => {
  it('deduplicates source IDs so one source cannot generate repeated fetches', () => {
    const prefs = sanitizeNewsSourcePrefs({ order: ['bleepingcomputer', 'bleepingcomputer'], disabled: [] });
    expect(resolveActiveNewsSources(prefs).filter(source => source.id === 'bleepingcomputer')).toHaveLength(1);
  });
  it('sanitizes unknown ids from prefs', () => {
    const prefs = sanitizeNewsSourcePrefs({
      order: ['bleepingcomputer', 'unknown-feed', 'krebsonsecurity'],
      disabled: ['not-real', 'securityweek'],
    });
    expect(prefs.order).toContain('bleepingcomputer');
    expect(prefs.order).not.toContain('unknown-feed');
    expect(prefs.disabled).toEqual(['securityweek']);
  });

  it('merges missing catalog ids into order', () => {
    const prefs = sanitizeNewsSourcePrefs({ order: ['bleepingcomputer'], disabled: [] });
    expect(prefs.order.length).toBeGreaterThan(1);
    expect(prefs.order[0]).toBe('bleepingcomputer');
  });

  it('returns default prefs when storage is empty', () => {
    const prefs = sanitizeNewsSourcePrefs(undefined);
    expect(prefs.order.length).toBe(NEWS_SOURCE_CATALOG.length);
  });

  it('resolves active sources honoring disabled list', () => {
    const prefs = defaultNewsSourcePrefs();
    const disabledId = prefs.order.find((id) => id !== 'bleepingcomputer') ?? '';
    const active = resolveActiveNewsSources({
      order: prefs.order,
      disabled: [disabledId],
    });
    expect(active.some((s) => s.id === disabledId)).toBe(false);
    expect(active.some((s) => s.id === 'bleepingcomputer')).toBe(true);
  });

  it('returns empty list when all sources disabled', () => {
    const prefs = defaultNewsSourcePrefs();
    const active = resolveActiveNewsSources({
      order: prefs.order,
      disabled: [...prefs.order],
    });
    expect(active).toEqual([]);
  });
});
