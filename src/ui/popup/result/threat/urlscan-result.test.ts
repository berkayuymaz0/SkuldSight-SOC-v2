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
  it('does not state clean from a submitted scan while coverage is incomplete', () => {
    const base = { ok: true, ioc: 'https://x.example/', iocKind: 'url' } as const;
    const vtFailed = mergeSubmittedUrlscanResult({ ...base, peerSlots: {
      vt: { status: 'error', signals: {} },
      urlscan: { status: 'ok', signals: { threatLevel: 'unknown' } },
    } }, { ok: true, found: true, classification: 'legitimate' });
    expect(vtFailed.threatLevel).toBe('unknown');
    expect(vtFailed.presentation?.aggregateThreat).toBe('unknown');

    const pending = mergeSubmittedUrlscanResult({ ...base, peerSlots: {
      vt: { status: 'ok', signals: { threatLevel: 'unknown' } },
      abuse: { status: 'pending', signals: {} },
    } }, { ok: true, found: true, classification: 'legitimate' });
    expect(pending.threatLevel).toBe('unknown');

    const complete = mergeSubmittedUrlscanResult({ ...base, peerSlots: {
      vt: { status: 'ok', signals: { threatLevel: 'unknown' } },
    } }, { ok: true, found: true, classification: 'legitimate' });
    expect(complete.threatLevel).toBe('clean');
  });
});
