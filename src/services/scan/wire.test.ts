// toRunResult — presentation-first wire + LEGACY_FLAT_BRIDGE both branches.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { peerData } from '@/core/integrations';
import { setLegacyFlatBridgeReaderForTests } from '@/shared/scan/legacy-flat-bridge';

import { composePresentation } from './compose';
import type { ComposePresentationOpts, ScanPresentation } from './compose';
import type { ScanResult } from './result';
import { toRunResult } from './wire';

type ComposeFn = (
  result: ScanResult,
  opts?: ComposePresentationOpts,
) => ScanPresentation;

const { composeState } = vi.hoisted(() => ({
  composeState: {
    actual: null as ComposeFn | null,
    spy: null as ReturnType<typeof vi.fn> | null,
  },
}));

vi.mock('./compose', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./compose')>();
  composeState.actual = actual.composePresentation;
  composeState.spy = vi.fn(actual.composePresentation);
  return {
    ...actual,
    composePresentation: composeState.spy,
  };
});

function sampleResult(): ScanResult {
  return {
    ok: true,
    ioc: '1.1.1.1',
    iocKind: 'ip',
    byIntegration: {
      vt: {
        integrationId: 'vt',
        status: 'ok',
        data: peerData(
          {
            stats: {
              malicious: 0,
              suspicious: 0,
              undetected: 1,
              harmless: 0,
              timeout: 0,
              failure: 0,
              confirmedTimeout: 0,
              typeUnsupported: 0,
            },
          },
          { threatLevel: 'clean' },
        ),
      },
      abuse: {
        integrationId: 'abuse',
        status: 'ok',
        data: peerData({ abuseipdb: { ok: true, score: 0 } }, { score: 0, threatLevel: 'clean' }),
      },
    },
  };
}

describe('toRunResult / LEGACY_FLAT_BRIDGE', () => {
  beforeEach(() => {
    composeState.spy?.mockImplementation((...args: Parameters<ComposeFn>) =>
      composeState.actual!(...args),
    );
  });

  afterEach(() => {
    setLegacyFlatBridgeReaderForTests(null);
    composeState.spy?.mockReset();
  });

  it('default path: presentation + meta only (no flat peer bags)', () => {
    setLegacyFlatBridgeReaderForTests(() => false);

    const wire = toRunResult(sampleResult());
    expect(composePresentation).toHaveBeenCalledWith(
      expect.objectContaining({ ioc: '1.1.1.1' }),
      expect.objectContaining({ includeLegacy: false }),
    );
    expect(wire.presentation?.cards?.some((c) => c.id === 'vt')).toBe(true);
    expect(wire.scanResult?.byIntegration.vt).toBeTruthy();
    expect(wire).not.toHaveProperty('stats');
    expect(wire).not.toHaveProperty('abuseipdb');
    expect(wire.threatLevel).toBeTruthy();
  });

  it('LEGACY_FLAT_BRIDGE on: includeLegacy + spreads presentation.legacy', () => {
    composeState.spy?.mockImplementation((result: ScanResult, opts?: ComposePresentationOpts) => {
      expect(opts?.includeLegacy).toBe(true);
      const built = composeState.actual!(result, opts);
      return {
        ...built,
        legacy: {
          ok: true,
          ioc: result.ioc,
          iocKind: result.iocKind,
          stats: {
            malicious: 9,
            suspicious: 0,
            undetected: 1,
            harmless: 0,
            timeout: 0,
            failure: 0,
            confirmedTimeout: 0,
            typeUnsupported: 0,
          },
          abuseipdb: { ok: true, score: 1 },
        },
      };
    });
    setLegacyFlatBridgeReaderForTests(() => true);

    const wire = toRunResult(sampleResult());
    expect(composePresentation).toHaveBeenCalledWith(
      expect.objectContaining({ ioc: '1.1.1.1' }),
      expect.objectContaining({ includeLegacy: true }),
    );
    expect(wire.stats).toMatchObject({ malicious: 9, undetected: 1 });
    expect(wire.abuseipdb).toEqual({ ok: true, score: 1 });
    expect(wire.presentation?.cards?.some((c) => c.id === 'vt')).toBe(true);
  });

  it('reads LEGACY_FLAT_BRIDGE at call time (not frozen at import)', () => {
    let enabled = false;
    setLegacyFlatBridgeReaderForTests(() => enabled);

    const off = toRunResult(sampleResult());
    expect(off).not.toHaveProperty('stats');
    expect(composePresentation).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ includeLegacy: false }),
    );

    enabled = true;
    composeState.spy?.mockImplementation((result: ScanResult, opts?: ComposePresentationOpts) => ({
      ...composeState.actual!(result, opts),
      legacy: {
        ok: true,
        ioc: result.ioc,
        iocKind: result.iocKind,
        stats: {
          malicious: 3,
          suspicious: 0,
          undetected: 0,
          harmless: 0,
          timeout: 0,
          failure: 0,
          confirmedTimeout: 0,
          typeUnsupported: 0,
        },
      },
    }));
    const on = toRunResult(sampleResult());
    expect(composePresentation).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ includeLegacy: true }),
    );
    expect(on.stats).toMatchObject({ malicious: 3 });
  });
});
