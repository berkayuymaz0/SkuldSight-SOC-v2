// PEER_TO_FLAT / vt|abuse|usom envelope → legacy flat field mapping — success + error shapes.

import { describe, expect, it } from 'vitest';

import {
  abuseToLegacyFields,
  applyPeerDetailToFlat,
  hasPeerToFlat,
  PEER_TO_FLAT,
  usomToLegacyFields,
  vtToLegacyErrorFields,
  vtToLegacyFields,
} from '@/shared/scan/peer-to-flat';

describe('vtToLegacyFields', () => {
  it('spreads envelope detail and derives threatLevel/threatLevelVt from signals', () => {
    const fields = vtToLegacyFields({
      signals: { threatLevel: 'malicious' },
      detail: { malicious: 5, harmless: 60 },
    });
    expect(fields).toMatchObject({
      malicious: 5,
      harmless: 60,
      threatLevel: 'malicious',
      threatLevelVt: 'malicious',
    });
  });

  it('does not overwrite an existing threatLevel already present on detail', () => {
    const fields = vtToLegacyFields({
      signals: { threatLevel: 'malicious' },
      detail: { threatLevel: 'clean', threatLevelVt: 'clean' },
    });
    expect(fields.threatLevel).toBe('clean');
    expect(fields.threatLevelVt).toBe('clean');
  });

  it('accepts legacy flat (non-envelope) data as detail', () => {
    const fields = vtToLegacyFields({ malicious: 1, threatLevelVt: 'suspicious' });
    expect(fields.malicious).toBe(1);
    expect(fields.threatLevelVt).toBe('suspicious');
  });

  it('returns an empty object for null/non-object data', () => {
    expect(vtToLegacyFields(null)).toEqual({});
    expect(vtToLegacyFields(undefined)).toEqual({});
  });
});

describe('vtToLegacyErrorFields', () => {
  it('marks vtUnavailable only for not-configured / expired key', () => {
    expect(
      vtToLegacyErrorFields({ errorKey: 'errorVtNoKey' }),
    ).toEqual({ errorKey: 'errorVtNoKey', vtUnavailable: true });
    expect(
      vtToLegacyErrorFields({ status: 'disabled', errorKey: 'errorVtKeyExpired' }),
    ).toMatchObject({ vtUnavailable: true, errorKey: 'errorVtKeyExpired' });
  });

  it('forwards timeout/rate-limit errors without vtUnavailable', () => {
    expect(
      vtToLegacyErrorFields({ error: 'boom', errorKey: 'errorVtRateLimit' }),
    ).toEqual({ error: 'boom', errorKey: 'errorVtRateLimit' });
    expect(vtToLegacyErrorFields({})).toEqual({});
  });
});

describe('abuseToLegacyFields', () => {
  it('unwraps a nested abuseipdb detail and prefers detail.threatLevelAbuse', () => {
    const fields = abuseToLegacyFields({
      signals: { threatLevel: 'suspicious' },
      detail: { abuseipdb: { score: 80, ok: true }, threatLevelAbuse: 'malicious' },
    });
    expect(fields.abuseipdb).toEqual({ score: 80, ok: true });
    expect(fields.threatLevelAbuse).toBe('malicious');
  });

  it('falls back to signals.threatLevel when detail lacks its own threatLevelAbuse', () => {
    const fields = abuseToLegacyFields({
      signals: { threatLevel: 'clean' },
      detail: { score: 0 },
    });
    expect(fields.abuseipdb).toEqual({ score: 0 });
    expect(fields.threatLevelAbuse).toBe('clean');
  });

  it('uses the whole detail as abuseipdb when there is no nested abuseipdb key', () => {
    const fields = abuseToLegacyFields({ detail: { score: 12 } });
    expect(fields.abuseipdb).toEqual({ score: 12 });
  });

  it('produces only threatLevelAbuse (no abuseipdb) for a non-object detail with signals', () => {
    const fields = abuseToLegacyFields({ signals: { threatLevel: 'malicious' }, detail: null });
    expect(fields).toEqual({ threatLevelAbuse: 'malicious' });
  });

  it('returns an empty object for null data with no signals', () => {
    expect(abuseToLegacyFields(null)).toEqual({});
  });
});

describe('usomToLegacyFields', () => {
  it('unwraps a nested usom detail and prefers detail.threatLevelUsom', () => {
    const fields = usomToLegacyFields({
      signals: { threatLevel: 'suspicious' },
      detail: { usom: { listed: true }, threatLevelUsom: 'malicious' },
    });
    expect(fields.usom).toEqual({ listed: true });
    expect(fields.threatLevelUsom).toBe('malicious');
  });

  it('uses the whole detail as usom when there is no nested usom key', () => {
    const fields = usomToLegacyFields({ detail: { listed: false } });
    expect(fields.usom).toEqual({ listed: false });
  });

  it('falls back to signals.threatLevel when detail lacks threatLevelUsom', () => {
    const fields = usomToLegacyFields({ signals: { threatLevel: 'clean' }, detail: { listed: false } });
    expect(fields.threatLevelUsom).toBe('clean');
  });

  it('produces only threatLevelUsom (no usom) for a non-object detail with signals', () => {
    const fields = usomToLegacyFields({ signals: { threatLevel: 'malicious' }, detail: 'raw-string' });
    expect(fields).toEqual({ threatLevelUsom: 'malicious' });
  });

  it('returns an empty object for null data with no signals', () => {
    expect(usomToLegacyFields(null)).toEqual({});
  });
});

describe('PEER_TO_FLAT / hasPeerToFlat / applyPeerDetailToFlat', () => {
  it('maps exactly the known peer ids', () => {
    expect(Object.keys(PEER_TO_FLAT).sort()).toEqual([
      'abuse', 'dshield', 'hashlookup', 'internetdb', 'layer3intel', 'malwarebazaar', 'otx', 'spamhaus',
      'threatfox', 'urlhaus', 'urlscan', 'usom', 'vt',
    ]);
    expect(hasPeerToFlat('vt')).toBe(true);
    expect(hasPeerToFlat('abuse')).toBe(true);
    expect(hasPeerToFlat('usom')).toBe(true);
    expect(hasPeerToFlat('urlscan')).toBe(true);
    expect(hasPeerToFlat('unknown-peer')).toBe(false);
  });

  it('does not create legacy flat URLScan.io fields', () => {
    const payload: Record<string, unknown> = { ioc: 'example.com' };
    applyPeerDetailToFlat(payload, 'urlscan', {
      detail: { urlscan: { ok: true, found: true } },
    });
    expect(payload).toEqual({ ioc: 'example.com' });
  });

  it('applies known peer detail onto the payload in place', () => {
    const payload: Record<string, unknown> = { ioc: '1.2.3.4' };
    applyPeerDetailToFlat(payload, 'abuse', { detail: { score: 42 } });
    expect(payload.abuseipdb).toEqual({ score: 42 });
    expect(payload.ioc).toBe('1.2.3.4');
  });

  it('marks vtUnavailable only for peerId=vt with markVtError, not for other peers', () => {
    const vtPayload: Record<string, unknown> = {};
    applyPeerDetailToFlat(vtPayload, 'vt', { detail: {} }, { markVtError: true });
    expect(vtPayload.vtUnavailable).toBe(true);

    const abusePayload: Record<string, unknown> = {};
    applyPeerDetailToFlat(abusePayload, 'abuse', { detail: {} }, { markVtError: true });
    expect(abusePayload.vtUnavailable).toBeUndefined();
  });

  it('is a no-op for an unknown peerId', () => {
    const payload: Record<string, unknown> = { ioc: 'x' };
    applyPeerDetailToFlat(payload, 'unknown-peer', { detail: { anything: 1 } });
    expect(payload).toEqual({ ioc: 'x' });
  });
});
