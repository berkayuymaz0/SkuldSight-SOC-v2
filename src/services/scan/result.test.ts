// Peer lookup birleştirme ve envelope birim testleri.

import { describe, expect, it } from 'vitest';

import { ensurePluginsRegistered } from '@/services/integrations/register-all';

ensurePluginsRegistered();

import { composeAggregateThreat } from './compose';
import { fromLegacyScanPayload, toLegacyScanPayload } from './payload';
import { peerData } from '@/core/integrations';
import {
  mergeIntegrationLookups,
  mergeScanResults,
  type IntegrationLookupResult,
} from './result';

describe('mergeIntegrationLookups', () => {
  it('marks ok when any peer succeeds (partial success)', () => {
    const lookups: IntegrationLookupResult[] = [
      { integrationId: 'vt', status: 'error', error: 'quota' },
      {
        integrationId: 'abuse',
        status: 'ok',
        data: peerData(
          { abuseipdb: { ok: true, score: 80 } },
          { threatLevel: 'malicious', score: 80 },
        ),
      },
    ];
    const result = mergeIntegrationLookups('1.2.3.4', 'ip', lookups);
    expect(result.ok).toBe(true);
    expect(result.byIntegration.vt?.status).toBe('error');
    expect(result.byIntegration.abuse?.status).toBe('ok');
  });

  it('is not ok when all peers error', () => {
    const result = mergeIntegrationLookups('1.2.3.4', 'ip', [
      { integrationId: 'vt', status: 'error', error: 'fail', errorKey: 'errorVtRateLimit' },
      { integrationId: 'abuse', status: 'error', error: 'fail' },
    ]);
    expect(result.ok).toBe(false);
    expect(result.errorKey).toBe('errorVtRateLimit');
  });

  it('empty lookups → errorNoProvider', () => {
    const result = mergeIntegrationLookups('1.2.3.4', 'ip', []);
    expect(result.ok).toBe(false);
    expect(result.errorKey).toBe('errorNoProvider');
  });

  it('all disabled/skipped → ok false with errorNoProvider', () => {
    const result = mergeIntegrationLookups('1.2.3.4', 'ip', [
      { integrationId: 'vt', status: 'disabled' },
      { integrationId: 'abuse', status: 'skipped' },
    ]);
    expect(result.ok).toBe(false);
    expect(result.errorKey).toBe('errorNoProvider');
  });

  it('surfaces peer errorKey when mixed with disabled (not errorNoProvider)', () => {
    const result = mergeIntegrationLookups('example.com', 'domain', [
      { integrationId: 'vt', status: 'error', error: 'boom', errorKey: 'errorVtUnauthorized' },
      { integrationId: 'usom', status: 'disabled' },
    ]);
    expect(result.ok).toBe(false);
    expect(result.errorKey).toBe('errorVtUnauthorized');
  });

  it('coerces VT errorVtNotFound into ok empty (no errorNoProvider)', () => {
    const result = mergeIntegrationLookups('deadbeef', 'file', [
      {
        integrationId: 'vt',
        status: 'error',
        error: 'Not found',
        errorKey: 'errorVtNotFound',
        errorVars: { kind: 'file' },
      },
      { integrationId: 'abuse', status: 'skipped' },
      { integrationId: 'usom', status: 'skipped' },
    ]);
    expect(result.ok).toBe(true);
    expect(result.errorKey).toBeUndefined();
    expect(result.byIntegration.vt).toMatchObject({
      status: 'ok',
      data: { detail: { vtNotFound: true, vtNotFoundKind: 'file' } },
    });
  });
});

describe('mergeScanResults', () => {
  it('later overwrites same integration id', () => {
    const base = mergeIntegrationLookups('example.com', 'domain', [
      {
        integrationId: 'vt',
        status: 'ok',
        data: peerData({ threatLevel: 'clean' }, { threatLevel: 'clean' }),
      },
    ]);
    const extra = mergeIntegrationLookups('example.com', 'domain', [
      {
        integrationId: 'vt',
        status: 'ok',
        data: peerData({ threatLevel: 'malicious' }, { threatLevel: 'malicious' }),
      },
      {
        integrationId: 'usom',
        status: 'ok',
        data: peerData({ usom: { listed: true } }, { threatLevel: 'malicious', listed: true }),
      },
    ]);
    const merged = mergeScanResults(base, extra);
    expect(merged.byIntegration.vt?.data?.signals?.threatLevel).toBe('malicious');
    expect(merged.byIntegration.usom?.status).toBe('ok');
  });
});

describe('toLegacyScanPayload / fromLegacyScanPayload', () => {
  it('round-trips abuse-only peer data into flat payload', () => {
    const result = mergeIntegrationLookups('8.8.8.8', 'ip', [
      {
        integrationId: 'abuse',
        status: 'ok',
        data: peerData(
          { abuseipdb: { ok: true, score: 10, totalReports: 1 } },
          { threatLevel: 'clean', score: 10 },
        ),
      },
    ]);
    const legacy = toLegacyScanPayload(result);
    expect(legacy.ok).toBe(true);
    expect(legacy.ioc).toBe('8.8.8.8');
    expect(legacy.abuseipdb).toEqual({ ok: true, score: 10, totalReports: 1 });
    expect(legacy.threatLevelAbuse).toBe('clean');

    const back = fromLegacyScanPayload(legacy);
    expect(back.byIntegration.abuse?.status).toBe('ok');
    expect(back.byIntegration.abuse?.data?.detail).toBeTruthy();
  });

  it('maps vt peer envelope onto legacy payload', () => {
    const legacy = toLegacyScanPayload(
      mergeIntegrationLookups('example.com', 'domain', [
        {
          integrationId: 'vt',
          status: 'ok',
          data: peerData(
            {
              ok: true,
              ioc: 'example.com',
              iocKind: 'domain',
              stats: {
                malicious: 0,
                suspicious: 0,
                undetected: 70,
                harmless: 10,
                timeout: 0,
                failure: 0,
                confirmedTimeout: 0,
                typeUnsupported: 0,
              },
              threatLevel: 'clean',
              permalink: 'https://www.virustotal.com/gui/domain/example.com',
            },
            { threatLevel: 'clean' },
          ),
        },
      ]),
    );
    expect(legacy.stats?.undetected).toBe(70);
    expect(legacy.permalink).toContain('virustotal');
  });
});

describe('composeAggregateThreat', () => {
  it('combines vt + abuse scores for IP', () => {
    const result = mergeIntegrationLookups('1.1.1.1', 'ip', [
      {
        integrationId: 'vt',
        status: 'ok',
        data: peerData({ threatLevel: 'clean' }, { threatLevel: 'clean' }),
      },
      {
        integrationId: 'abuse',
        status: 'ok',
        data: peerData({ abuseipdb: { ok: true, score: 90 } }, { threatLevel: 'malicious', score: 90 }),
      },
    ]);
    expect(composeAggregateThreat(result)).toBe('malicious');
  });

  it('ignores error peers when aggregating', () => {
    const result = mergeIntegrationLookups('example.com', 'domain', [
      {
        integrationId: 'vt',
        status: 'ok',
        data: peerData({}, { threatLevel: 'suspicious' }),
      },
      {
        integrationId: 'usom',
        status: 'error',
        error: 'fail',
        data: peerData({}, { threatLevel: 'malicious' }),
      },
    ]);
    expect(composeAggregateThreat(result)).toBe('suspicious');
  });

  it('uses maxThreat across domain peers', () => {
    const result = mergeIntegrationLookups('example.com', 'domain', [
      {
        integrationId: 'vt',
        status: 'ok',
        data: peerData({}, { threatLevel: 'clean' }),
      },
      {
        integrationId: 'usom',
        status: 'ok',
        data: peerData({}, { threatLevel: 'malicious', listed: true }),
      },
    ]);
    expect(composeAggregateThreat(result)).toBe('malicious');
  });
});
