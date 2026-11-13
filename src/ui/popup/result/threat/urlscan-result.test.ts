import { describe, expect, it } from 'vitest';
import { mergeSubmittedUrlscanResult } from './urlscan-result';
import type { ScanResultPayload } from '@/ui/popup/state';

describe('submitted URLScan result merge', () => {
  it('preserves an independent malicious provider and ignores failed provider signals', () => {
    const previous: ScanResultPayload = { ok: true, ioc: 'example.com', iocKind: 'domain', peerSlots: {
      threatfox: { status: 'ok', signals: { threatLevel: 'malicious' } },
      vt: { status: 'error', signals: { threatLevel: 'clean' } },
      urlscan: { status: 'ok', signals: { threatLevel: 'unknown' } },
    } };
    const updated = mergeSubmittedUrlscanResult(previous, { ok: true, found: true, classification: 'legitimate' });
    expect(updated.threatLevel).toBe('malicious');
    expect(updated.presentation?.cards.find(c => c.id === 'urlscan')?.signals?.threatLevel).toBe('clean');
    expect(previous.peerSlots?.urlscan?.signals).toEqual({ threatLevel: 'unknown' });
  });
  it('keeps unclassified results neutral when no peer provides a verdict', () => {
    const updated = mergeSubmittedUrlscanResult({ ok: true, peerSlots: {
      vt: { status: 'error', signals: { threatLevel: 'malicious' } },
    } }, { ok: true, found: true, classification: 'unknown' });
    expect(updated.threatLevel).toBe('unknown');
  });
});
