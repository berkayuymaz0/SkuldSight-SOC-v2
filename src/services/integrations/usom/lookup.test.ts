// USOM address API yardımcıları birim testleri.

import { describe, expect, it, vi } from 'vitest';

import {
  lookupUsomForIoc,
  mergeUsomIntoScanPayload,
  normalizeUsomAddress,
} from './lookup';
import { fetchTextWithTimeout } from '@/services/feeds/cache';
import type { ScanPayload } from '@/services/integrations/vt/parse/types';

vi.mock('@/services/feeds/cache', () => ({
  fetchTextWithTimeout: vi.fn(),
  NEWS_FETCH_TIMEOUT_MS: 5000,
}));

describe('normalizeUsomAddress', () => {
  it('returns null when url is missing', () => {
    expect(normalizeUsomAddress({ id: 1 })).toBeNull();
  });

  it('normalizes address rows', () => {
    expect(
      normalizeUsomAddress({
        id: 7,
        url: 'https://evil.example',
        type: 'domain',
        source: 'US',
        date: '2026-01-01',
        criticality_level: 2,
      }),
    ).toEqual({
      id: 7,
      url: 'https://evil.example',
      type: 'domain',
      desc: '',
      source: 'US',
      date: '2026-01-01',
      criticality_level: 2,
      connectiontype: '',
    });
  });
});

describe('lookupUsomForIoc IP matching', () => {
  it('uses exact IP match and avoids partial substring hits', async () => {
    vi.mocked(fetchTextWithTimeout).mockResolvedValue(
      JSON.stringify({
        models: [
          {
            id: 1,
            url: '11.1.1.10',
            type: 'ip',
            desc: '',
            source: '',
            date: '',
            criticality_level: 2,
            connectiontype: '',
          },
          {
            id: 2,
            url: '1.1.1.1',
            type: 'ip',
            desc: '',
            source: '',
            date: '',
            criticality_level: 2,
            connectiontype: '',
          },
        ],
        totalCount: 2,
        page: 1,
        pageCount: 1,
      }),
    );

    const result = await lookupUsomForIoc('1.1.1.1', 'ip');

    expect(result.listed).toBe(true);
    expect(result.match?.id).toBe(2);
  });
});

describe('mergeUsomIntoScanPayload', () => {
  it('elevates threat level when USOM lists IOC without downgrading', () => {
    const payload: ScanPayload = {
      ok: true,
      ioc: 'createmal.digital',
      iocKind: 'domain',
      threatLevel: 'clean',
    };

    mergeUsomIntoScanPayload(payload, {
      ok: true,
      applicable: true,
      listed: true,
      criticality: 2,
      match: {
        id: 1135404,
        url: 'createmal.digital',
        type: 'domain',
        desc: '',
        source: 'US',
        date: '2026-01-01',
        criticality_level: 2,
        connectiontype: '',
      },
    });

    expect(payload.threatLevelVt).toBe('clean');
    expect(payload.threatLevelUsom).toBe('malicious');
    expect(payload.threatLevel).toBe('malicious');
  });
});
