// Inline IoC scan + panel open (hover chip and panel callers).

import { sendToBackground } from '@/content/send-to-background';
import {
  applyMarkRiskStateForAll,
  inlineCacheKey,
} from '@/content/page-ioc';
import {
  attachPanelHandlers,
  ensureDomainPanel,
  inlineScanCacheSet,
  inlineScanCacheGet,
  isPanelDismissedForCurrentScan,
  panelDisplayLabel,
  positionPanelNearMark,
  renderPanelError,
  renderPanelLoading,
  renderPanelResult,
} from '@/content/panel/index';
import { showCveCard } from '@/content/cve-card';
import { showPanelNote } from '@/content/panel/note-line';
import { cs, type ContentIocKind, type ContentScanResult, type IocMark } from '@/content/state';
import {
  finalizePendingScanPayload,
  finalizeWithTerminalResult,
} from '@/shared/scan/finalize-pending-payload';
import { hasAnyPendingPeer } from '@/shared/scan/peer-status';
import { bumpSessionAndDisconnect } from '@/shared/scan/port-session-cancel';
import { createSingleScanPortSession } from '@/shared/scan/port-session';
import { decidePortInterrupt, softTerminalErrorKeyFor } from '@/shared/scan/port-terminal';
import { INLINE_SCAN_TIMEOUT_MS, PHASE_B_TIMEOUT_MS } from '@/shared/scan/timeouts';
import { moveMarksForValue } from '@/content/highlight/marks';

/** A CVE is looked up in Heimdal, never scanned. */
type ScanMark = IocMark & { kind: ContentIocKind };
const isScanMark = (mark: IocMark): mark is ScanMark => mark.kind !== 'cve';

function wakeServiceWorkerThen(callback: () => void): void {
  // Wake is best-effort; port setup below owns the visible connection error.
  void sendToBackground('GET_QUEUE').then(callback, callback);
}

function refreshChipAfterVerdict(kind: IocMark['kind'], value: string): void {
  // Lazy import avoids a cycle with hover-chip (chip -> scan -> chip refresh).
  void import('@/content/highlight/hover-chip').then((mod) => {
    mod.refreshHoverChipIfShowing(kind, value);
  });
}

/** Draws the panel now and remembers how, so a language change can draw it again. */
function drawPanel(mark: ScanMark, render: (panel: HTMLElement, label: string) => void): void {
  cs.panelRedraw = () => {
    render(ensureDomainPanel(), panelDisplayLabel(mark.kind, mark.value));
    attachPanelHandlers(mark.value);
    positionPanelNearMark(mark);
  };
  cs.panelRescan = () => runInlineScan(mark, true);
  cs.panelRedraw();
}

function drawResult(mark: ScanMark, res: ContentScanResult): void {
  const session = cs.inlineScanGeneration;
  drawPanel(mark, (panel, label) => {
    renderPanelResult(panel, label, res, mark.kind);
    showPanelNote(
      panel,
      // The scanned value, as in the popup: both surfaces find the same record.
      { iocKind: mark.kind, ioc: res.ioc || mark.value },
      session,
      () => session === cs.inlineScanGeneration && cs.panelRedraw !== null,
    );
  });
}

/** Use cached result when available, otherwise trigger background scan. */
export function showCachedOrScanPanel(mark: IocMark): void {
  if (!isScanMark(mark)) {
    showCveCard(mark);
    return;
  }
  const iocKind = mark.kind;
  const value = mark.value;
  const cacheKey = inlineCacheKey(iocKind, value);
  const cached = inlineScanCacheGet(cacheKey);
  if (cached?.ok) {
    // Cached navigation also supersedes a live scan (including its delayed SW wake).
    // bump session ⇒ disconnect (shared cancel façade).
    bumpSessionAndDisconnect({
      bumpSession: () => {
        cs.inlineScanGeneration += 1;
      },
      takePort: () => {
        // Prefer session cleanup (clears timers) when registered; else raw port.
        const cleanup = cs.inlineScanSessionCleanup;
        if (cleanup) {
          cs.inlineScanSessionCleanup = null;
          cleanup();
          return null;
        }
        const port = cs.inlineScanPort;
        cs.inlineScanPort = null;
        return port;
      },
    });
    cs.panelLastScanResult = cached;
    drawResult(mark, cached);
    applyMarkRiskStateForAll(iocKind, value, cached);
    refreshChipAfterVerdict(iocKind, value);
    return;
  }
  runInlineScan(mark);
}

function runInlineScan(mark: ScanMark, forceRefresh = false): void {
  const iocKind = mark.kind;
  const value = mark.value;
  // bump session ⇒ disconnect prior in-flight inline scan.
  bumpSessionAndDisconnect({
    bumpSession: () => {
      cs.inlineScanGeneration += 1;
    },
    takePort: () => {
      const cleanup = cs.inlineScanSessionCleanup;
      if (cleanup) {
        cs.inlineScanSessionCleanup = null;
        cleanup();
        return null;
      }
      const port = cs.inlineScanPort;
      cs.inlineScanPort = null;
      return port;
    },
  });
  const generation = cs.inlineScanGeneration;

  cs.panelLastScanResult = null;
  moveMarksForValue(iocKind, value, 'pending');
  refreshChipAfterVerdict(iocKind, value);
  drawPanel(mark, renderPanelLoading);

  // Overall timer + helpers before SW wake/connect — connect throw must not stick loading.
  let handled = false;
  let awaitingFinal = false;
  let timeoutTimer: number | null = null;
  let sessionHandle: ReturnType<typeof createSingleScanPortSession> | null = null;

  function isStale(): boolean {
    return generation !== cs.inlineScanGeneration || isPanelDismissedForCurrentScan();
  }

  function clearTimeoutTimer(): void {
    if (timeoutTimer !== null) {
      window.clearTimeout(timeoutTimer);
      timeoutTimer = null;
    }
  }

  function finishPort(): void {
    handled = true;
    awaitingFinal = false;
    clearTimeoutTimer();
    if (cs.inlineScanSessionCleanup) {
      cs.inlineScanSessionCleanup = null;
    }
    if (cs.inlineScanPort === sessionHandle?.port) {
      cs.inlineScanPort = null;
    }
    sessionHandle?.finish();
  }

  function finishWithError(errorKey: string): void {
    if (handled || isStale()) {
      // Still abort SW work if dismiss raced after connect.
      if (!handled && isPanelDismissedForCurrentScan()) {
        finishPort();
      }
      return;
    }
    handled = true;
    awaitingFinal = false;
    clearTimeoutTimer();
    if (cs.inlineScanSessionCleanup) {
      cs.inlineScanSessionCleanup = null;
    }
    if (cs.inlineScanPort === sessionHandle?.port) {
      cs.inlineScanPort = null;
    }
    cs.panelLastScanResult = null;
    applyMarkRiskStateForAll(iocKind, value, { ok: false });
    refreshChipAfterVerdict(iocKind, value);
    drawPanel(mark, (panel, label) => renderPanelError(panel, label, { errorKey }));
    sessionHandle?.finish();
  }

  /** Dismissed or superseded: without a result the marks must not stay "scanning". */
  function cancelSession(): void {
    const unresolved = !handled && !cs.panelLastScanResult;
    finishPort();
    if (unresolved) {
      moveMarksForValue(iocKind, value, 'unknown');
      refreshChipAfterVerdict(iocKind, value);
    }
  }

  // Register before SW wake so dismiss/restart during wake still clears the overall timer.
  cs.inlineScanSessionCleanup = cancelSession;

  timeoutTimer = window.setTimeout(() => {
    if (handled) {
      return;
    }
    if (isStale()) {
      finishPort();
      return;
    }
    if (awaitingFinal && cs.panelLastScanResult) {
      finalizePartialAsTerminal();
      return;
    }
    finishWithError('errorScanTimeout');
  }, INLINE_SCAN_TIMEOUT_MS);

  function finalizePartialAsTerminal(
    errorKey?: string,
    terminal?: ContentScanResult | null,
  ): void {
    if (handled || isStale()) {
      if (!handled && isPanelDismissedForCurrentScan()) {
        finishPort();
      }
      return;
    }
    awaitingFinal = false;
    handled = true;
    clearTimeoutTimer();
    if (cs.inlineScanSessionCleanup) {
      cs.inlineScanSessionCleanup = null;
    }
    if (cs.inlineScanPort === sessionHandle?.port) {
      cs.inlineScanPort = null;
    }
    const last = cs.panelLastScanResult;
    if (last && terminal && errorKey) {
      applyPanelResult(finalizeWithTerminalResult(last, terminal, errorKey), 'final', {
        cache: false,
      });
    } else if (last && hasAnyPendingPeer(last)) {
      applyPanelResult(
        finalizePendingScanPayload(
          last,
          errorKey ? { errorKey } : undefined,
        ) as ContentScanResult,
        'final',
        {
          cache: false,
        },
      );
    }
    sessionHandle?.finish();
  }

  function applyPanelResult(
    res: ContentScanResult,
    phase: 'partial' | 'final',
    opts?: { cache?: boolean },
  ): void {
    if (isStale()) {
      return;
    }
    // Presentation-first: panel dual-reads peerSlots/presentation (ADR-021 / Wave 6).
    // No applyPresentationToFlatPayload on the streaming content path.
    const finalRes = { ...res } as ContentScanResult;
    cs.panelLastScanResult = finalRes;
    if (phase === 'final' && opts?.cache !== false) {
      inlineScanCacheSet(inlineCacheKey(iocKind, value), finalRes);
    }
    applyMarkRiskStateForAll(iocKind, value, finalRes);
    refreshChipAfterVerdict(iocKind, value);
    drawResult(mark, finalRes);
  }

  wakeServiceWorkerThen(() => {
    // Dismiss during SW wake must not connect — otherwise port/SW orphan until timeout.
    if (generation !== cs.inlineScanGeneration || isPanelDismissedForCurrentScan() || handled) {
      return;
    }

    try {
      sessionHandle = createSingleScanPortSession({
        isStale,
        phaseBTimeoutMs: PHASE_B_TIMEOUT_MS,
        onPhaseBTimeout: () => {
          finalizePartialAsTerminal(softTerminalErrorKeyFor('phase_b_timeout'));
        },
        onInvalidMessage: () => {
          if (handled || isStale()) {
            if (!handled && isPanelDismissedForCurrentScan()) {
              finishPort();
            }
            return;
          }
          if (cs.inlineScanPort === sessionHandle?.port) {
            cs.inlineScanPort = null;
          }
          const decision = decidePortInterrupt({
            reason: 'invalid_message',
            hasPartialProgress: !!(awaitingFinal && cs.panelLastScanResult),
          });
          if (decision.kind === 'soft_finalize') {
            finalizePartialAsTerminal(decision.errorKey);
            return;
          }
          finishWithError(decision.errorKey);
        },
        onDisconnect: () => {
          if (cs.inlineScanPort === sessionHandle?.port) {
            cs.inlineScanPort = null;
          }
          if (handled || isStale()) {
            finishPort();
            return;
          }
          const decision = decidePortInterrupt({
            reason: 'disconnect',
            hasPartialProgress: !!(awaitingFinal && cs.panelLastScanResult),
          });
          if (decision.kind === 'soft_finalize') {
            finalizePartialAsTerminal(decision.errorKey);
            return;
          }
          finishWithError(decision.errorKey);
        },
        onDecision: (decision) => {
          if (handled || isStale()) {
            if (!handled && isPanelDismissedForCurrentScan()) {
              finishPort();
            }
            return;
          }

          if (decision.kind === 'error_missing_result') {
            const interrupt = decidePortInterrupt({
              reason: 'missing_result',
              hasPartialProgress: false,
            });
            finishWithError(interrupt.errorKey);
            return;
          }

          if (decision.kind === 'error_finish') {
            const result = decision.result as { errorKey?: unknown } | null;
            const interrupt = decidePortInterrupt({
              reason: 'error_finish',
              hasPartialProgress: !!(awaitingFinal && cs.panelLastScanResult),
              result,
            });
            if (interrupt.kind === 'soft_finalize') {
              finalizePartialAsTerminal(
                interrupt.errorKey,
                decision.result as ContentScanResult | null,
              );
              return;
            }
            handled = true;
            awaitingFinal = false;
            clearTimeoutTimer();
            if (cs.inlineScanSessionCleanup) {
              cs.inlineScanSessionCleanup = null;
            }
            if (cs.inlineScanPort === sessionHandle?.port) {
              cs.inlineScanPort = null;
            }
            cs.panelLastScanResult = null;
            applyMarkRiskStateForAll(iocKind, value, { ok: false });
            refreshChipAfterVerdict(iocKind, value);
            const failure = (decision.result as ContentScanResult) || {
              errorKey: softTerminalErrorKeyFor('error_finish'),
            };
            drawPanel(mark, (panel, label) => renderPanelError(panel, label, failure));
            sessionHandle?.finish();
            return;
          }

          if (decision.kind === 'apply_wait') {
            awaitingFinal = true;
            if (decision.clearOverallTimeout) {
              clearTimeoutTimer();
            }
            applyPanelResult(decision.result as ContentScanResult, 'partial');
            return;
          }

          if (decision.kind === 'apply_finish') {
            applyPanelResult(decision.result as ContentScanResult, decision.phase);
            finishPort();
          }
        },
      });
    } catch (err) {
      // Port connect threw — tear down loading UI (timer already registered).
      console.error(
        '[SkuldSight:content:inlineScan:connect]',
        err instanceof Error ? err.name : 'Error',
      );
      // After an extension update this old page script has no runtime left; only a reload helps.
      finishWithError(chrome.runtime?.id ? 'errorExtension' : 'errorExtensionReloaded');
      return;
    }

    cs.inlineScanPort = sessionHandle.port;
    sessionHandle.postScan({
      payload: value,
      stripNoise: false,
      source: 'content',
      ...(forceRefresh ? { forceRefresh: true } : {}),
    });
  });
}
