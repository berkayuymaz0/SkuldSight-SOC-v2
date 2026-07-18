import { describe, expect, it } from 'vitest';

import { formatNewsDate, formatNewsDateShort } from './shared';

describe('formatNewsDate', () => {
  it('formats epoch milliseconds', () => {
    const formatted = formatNewsDate(1_741_411_133_377);
    expect(formatted).not.toBe('1741411133377');
    expect(formatted.length).toBeGreaterThan(4);
  });

  it('formats numeric string timestamps', () => {
    const formatted = formatNewsDate('1741411133377');
    expect(formatted).not.toBe('1741411133377');
  });

  it('formats ISO date strings', () => {
    expect(formatNewsDate('2026-03-08T12:00:00Z')).toContain('2026');
  });

  it('returns empty string for empty input', () => {
    expect(formatNewsDate('')).toBe('');
    expect(formatNewsDate(null)).toBe('');
  });
});

describe('formatNewsDateShort', () => {
  it('formats as YYYY-MM-DD', () => {
    expect(formatNewsDateShort('2026-03-08T12:00:00Z')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('returns empty string for empty input', () => {
    expect(formatNewsDateShort('')).toBe('');
    expect(formatNewsDateShort(null)).toBe('');
  });
});
