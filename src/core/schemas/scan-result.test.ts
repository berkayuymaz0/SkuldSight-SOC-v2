// scan-result Zod şeması doğrulama testleri.

import { describe, expect, it } from 'vitest';

import { scanResultSchema, vtStatsSchema } from '@/core/schemas/scan-result';

describe('scan-result schemas', () => {
  it('parses a minimal successful scan payload', () => {
    const parsed = scanResultSchema.parse({
      ok: true,
      ioc: '8.8.8.8',
      iocKind: 'ip',
      stats: {
        malicious: 1,
        suspicious: 0,
        undetected: 70,
        harmless: 0,
      },
    });
    expect(parsed.ok).toBe(true);
    expect(parsed.iocKind).toBe('ip');
  });

  it('accepts optional abuse enrichment on scan results', () => {
    const parsed = scanResultSchema.parse({
      ok: true,
      ioc: '8.8.8.8',
      iocKind: 'ip',
      abuseipdb: {
        ok: true,
        score: 12,
        totalReports: 3,
        abuseLink: 'https://example.test/8.8.8.8',
      },
    });
    expect(parsed.abuseipdb?.ok).toBe(true);
  });

  it('validates vt stats shape', () => {
    expect(
      vtStatsSchema.parse({
        malicious: 0,
        suspicious: 0,
        undetected: 0,
        harmless: 0,
      }).malicious,
    ).toBe(0);
  });
});
