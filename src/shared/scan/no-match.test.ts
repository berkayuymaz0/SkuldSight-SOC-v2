import { describe, expect, it } from 'vitest';

import { isNoMatchScanFailure, promoteNoMatchScanResult } from '@/shared/scan/no-match';
import { decideSingleScanPortMessage } from '@/shared/scan/port-session-reducer';

describe('no-match scan failure', () => {
  it('detects errorVtNotFound as no-match', () => {
    expect(
      isNoMatchScanFailure({
        ok: false,
        errorKey: 'errorVtNotFound',
        errorVars: { kind: 'file' },
      }),
    ).toBe(true);
  });

  it('does not infer no-match from error text alone', () => {
    // e.g. another provider's top-level error, or an upstream 5xx page body.
    expect(
      isNoMatchScanFailure({
        ok: false,
        errorKey: 'errorUrlscanUnauthorized',
        error: 'API key not found',
        peerSlots: { vt: { status: 'error', errorKey: 'errorVtGeneric', error: '<html>404 Not Found</html>' } },
      }),
    ).toBe(false);
  });

  it('does not treat auth failures as no-match', () => {
    expect(
      isNoMatchScanFailure({
        ok: false,
        errorKey: 'errorVtUnauthorized',
      }),
    ).toBe(false);
  });

  it('promotes to ok empty VT detail', () => {
    const out = promoteNoMatchScanResult({
      ok: false,
      ioc: 'aabbcc',
      iocKind: 'file',
      errorKey: 'errorVtNotFound',
      errorVars: { kind: 'file' },
      error: 'Not found',
    }) as ReturnType<typeof promoteNoMatchScanResult> & {
      peerSlots?: Record<string, { status?: string; detail?: unknown }>;
    };
    expect(out.ok).toBe(true);
    expect(out.errorKey).toBeUndefined();
    expect(out.peerSlots?.vt).toMatchObject({
      status: 'ok',
      detail: { vtNotFound: true, vtNotFoundKind: 'file' },
    });
  });

  it('port reducer apply_finish instead of error_finish for not-found', () => {
    const decision = decideSingleScanPortMessage({
      type: 'SCAN_RESULT',
      phase: 'final',
      result: {
        ok: false,
        errorKey: 'errorVtNotFound',
        errorVars: { kind: 'domain' },
        ioc: 'missing.example',
        iocKind: 'domain',
      },
    });
    expect(decision.kind).toBe('apply_finish');
    if (decision.kind === 'apply_finish') {
      expect(decision.result.ok).toBe(true);
      expect(decision.result.errorKey).toBeUndefined();
    }
  });
});
