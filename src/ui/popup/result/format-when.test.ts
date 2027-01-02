import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/i18n', () => ({ uiLocale: () => 'tr' }));

import { formatWhen } from './format-when';

describe('formatWhen', () => {
  const before = process.env.TZ;
  beforeEach(() => { process.env.TZ = 'Europe/Istanbul'; });
  afterEach(() => { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; });

  it.each([
    '2026-12-22T22:39:08.000Z',
    '2026-12-22T22:39:08+00:00',
    '2026-12-22 22:39:08 UTC',
    '2026-12-23T00:39:08+0200',
  ])('writes %s in local time and names the zone', (value) => {
    expect(formatWhen(value)).toMatch(/^23\.12\.2026 01:39 (GMT\+3|TRT)$/);
  });

  it('does not shift a value whose zone is unknown', () => {
    expect(formatWhen('2024-12-13 07:31:42')).toBe('2024-12-13 07:31:42');
    expect(formatWhen('2024-12-13T07:31:42')).toBe('2024-12-13 07:31:42');
    expect(formatWhen('2026-01-01')).toBe('2026-01-01');
  });

  it('leaves other text and empty values alone', () => {
    expect(formatWhen('created 2026-12-22 22:39:08 UTC')).toBe('created 2026-12-22 22:39:08 UTC');
    expect(formatWhen('2026-99-99 22:39:08 UTC')).toBe('2026-99-99 22:39:08 UTC');
    expect(formatWhen(null)).toBe('');
  });
});
