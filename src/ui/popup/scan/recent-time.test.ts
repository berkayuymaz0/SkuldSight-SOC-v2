/**
 * @vitest-environment happy-dom
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { setLang } from '@/i18n';

import { formatRecentDate, formatRecentRelative } from './recent-time';

describe('formatRecentRelative', () => {
  beforeEach(() => {
    setLang('en');
  });

  const now = Date.UTC(2026, 0, 10, 12, 0, 0);

  it('returns just now under one minute', () => {
    expect(formatRecentRelative(now - 20_000, now)).toMatch(/just now|now/i);
  });

  it('returns minutes / hours / days', () => {
    expect(formatRecentRelative(now - 5 * 60_000, now)).toContain('5');
    expect(formatRecentRelative(now - 3 * 3_600_000, now)).toContain('3');
    expect(formatRecentRelative(now - 2 * 86_400_000, now)).toContain('2');
  });

  it('falls back to locale date after a week', () => {
    const label = formatRecentRelative(now - 10 * 86_400_000, now);
    expect(label.length).toBeGreaterThan(0);
    expect(label).not.toMatch(/ago/i);
  });
});

describe('formatRecentDate', () => {
  it('returns empty for invalid ts', () => {
    expect(formatRecentDate(0)).toBe('');
    expect(formatRecentDate(null)).toBe('');
  });

  it('returns locale string for valid ts', () => {
    expect(formatRecentDate(Date.UTC(2026, 0, 1))).toBeTruthy();
  });
});
