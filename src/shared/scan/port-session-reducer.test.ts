// Shared single-scan port reducer (Chrome-free).

import { describe, expect, it } from 'vitest';

import {
  decideSingleScanPortMessage,
  mergeScanResultPendingPeers,
  normalizeScanPortPhase,
  scanResultPeersPending,
} from '@/shared/scan/port-session-reducer';
import { INLINE_SCAN_TIMEOUT_MS, PHASE_B_TIMEOUT_MS, SINGLE_SCAN_TIMEOUT_MS } from '@/shared/scan/timeouts';

describe('port-session-reducer', () => {
  it('normalizes sync → partial and missing → final', () => {
    expect(normalizeScanPortPhase('sync')).toBe('partial');
    expect(normalizeScanPortPhase('partial')).toBe('partial');
    expect(normalizeScanPortPhase('final')).toBe('final');
    expect(normalizeScanPortPhase(undefined)).toBe('final');
  });

  it('merges top-level pendingPeers into result', () => {
    const merged = mergeScanResultPendingPeers(
      { ok: true, pendingPeers: ['abuse'], asyncPeersPending: false },
      ['usom'],
    );
    expect(merged?.pendingPeers).toEqual(['usom']);
    expect(merged?.asyncPeersPending).toBe(true);
  });

  it('forces asyncPeersPending false when pending list is empty', () => {
    const merged = mergeScanResultPendingPeers(
      { ok: true, pendingPeers: ['usom'], asyncPeersPending: true },
      [],
    );
    expect(merged?.pendingPeers).toEqual([]);
    expect(merged?.asyncPeersPending).toBe(false);
  });

  it('detects peers pending', () => {
    expect(scanResultPeersPending({ ok: true, pendingPeers: ['usom'] })).toBe(true);
    expect(scanResultPeersPending({ ok: true, asyncPeersPending: true })).toBe(true);
    expect(scanResultPeersPending({ ok: true, pendingPeers: [] })).toBe(false);
  });

  it('detects flag-less peerSlots/presentation pending status', () => {
    expect(
      scanResultPeersPending({
        ok: true,
        peerSlots: { usom: { status: 'pending' } },
      }),
    ).toBe(true);
    expect(
      scanResultPeersPending({
        ok: true,
        presentation: { cards: [{ id: 'vt', status: 'pending' }] },
      }),
    ).toBe(true);
    expect(
      scanResultPeersPending({
        ok: true,
        peerSlots: { usom: { status: 'ok' } },
      }),
    ).toBe(false);
  });

  it('decides apply_wait when peers pending on partial', () => {
    const d = decideSingleScanPortMessage({
      type: 'SCAN_RESULT',
      phase: 'partial',
      result: { ok: true, pendingPeers: ['usom'] },
    });
    expect(d.kind).toBe('apply_wait');
  });

  it('keeps the port open while a peer with an early verdict is still enriching', () => {
    const decision = decideSingleScanPortMessage({
      type: 'SCAN_RESULT',
      phase: 'partial',
      pendingPeers: ['vt'],
      result: { ok: true, peerSlots: { vt: { status: 'ok' } } },
    });
    expect(decision.kind).toBe('apply_wait');
  });

  it('keeps apply_wait on partial ok:false while peers pending', () => {
    const d = decideSingleScanPortMessage({
      type: 'SCAN_RESULT',
      phase: 'partial',
      result: { ok: false, errorKey: 'errorNoProvider', pendingPeers: ['usom'] },
    });
    expect(d.kind).toBe('apply_wait');
    if (d.kind === 'apply_wait') {
      expect(d.armPhaseB).toBe(true);
    }
  });

  it('decides error_finish when ok:false and no peers pending', () => {
    const d = decideSingleScanPortMessage({
      type: 'SCAN_RESULT',
      phase: 'final',
      result: { ok: false, error: 'boom' },
    });
    expect(d.kind).toBe('error_finish');
  });

  it('decides error_missing_result on final without result', () => {
    const d = decideSingleScanPortMessage({
      type: 'SCAN_RESULT',
      phase: 'final',
    });
    expect(d.kind).toBe('error_missing_result');
  });

  it('ignores alreadyFinished sessions', () => {
    expect(
      decideSingleScanPortMessage(
        { type: 'SCAN_RESULT', result: { ok: true } },
        { alreadyFinished: true },
      ).kind,
    ).toBe('ignore');
  });

  it('decides apply_finish on final success', () => {
    const d = decideSingleScanPortMessage({
      type: 'SCAN_RESULT',
      phase: 'final',
      result: { ok: true, pendingPeers: [] },
    });
    expect(d).toEqual({
      kind: 'apply_finish',
      result: expect.objectContaining({ ok: true }),
      phase: 'final',
    });
  });

  it('demotes lingering pending peers on final', () => {
    const d = decideSingleScanPortMessage({
      type: 'SCAN_RESULT',
      phase: 'final',
      result: {
        ok: true,
        pendingPeers: ['usom'],
        peerSlots: { usom: { status: 'pending' } },
      },
    });
    expect(d.kind).toBe('apply_finish');
    if (d.kind === 'apply_finish') {
      expect(d.result.pendingPeers).toEqual([]);
      expect(d.result.asyncPeersPending).toBe(false);
      expect((d.result.peerSlots as { usom?: { status?: string; errorKey?: string } })?.usom?.status).toBe(
        'error',
      );
      expect(
        (d.result.peerSlots as { usom?: { errorKey?: string } })?.usom?.errorKey,
      ).toBe('errorPeerTimeout');
    }
  });

  it('maps legacy sync phase to partial wait path', () => {
    const d = decideSingleScanPortMessage({
      type: 'SCAN_RESULT',
      phase: 'sync',
      result: { ok: true },
      pendingPeers: ['usom'],
    });
    expect(d.kind).toBe('apply_wait');
    if (d.kind === 'apply_wait') {
      expect(d.phase).toBe('partial');
    }
  });

  it('ignores stale or finished sessions', () => {
    expect(
      decideSingleScanPortMessage(
        { type: 'SCAN_RESULT', result: { ok: true } },
        { stale: true },
      ).kind,
    ).toBe('ignore');
  });
});

describe('scan timeouts', () => {
  it('exports shared Phase B and scan timeout constants', () => {
    // Phase B soft watchdog ≥ longest peer hang (VT poll) — max(PEER, VT).
    // Content inline + popup single walls align with Phase B so VT poll is not cut early.
    expect(PHASE_B_TIMEOUT_MS).toBe(SINGLE_SCAN_TIMEOUT_MS);
    expect(PHASE_B_TIMEOUT_MS).toBe(INLINE_SCAN_TIMEOUT_MS);
    expect(PHASE_B_TIMEOUT_MS).toBe(180_000);
  });
});
