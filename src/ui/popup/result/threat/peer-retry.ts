// Manual per-peer retry on popup error cards — RUN_INTEGRATION_LOOKUP + applyPeerLookupResponse.

import type { RunIntegrationLookupResponse } from '@/messaging/protocol';
import { t } from '@/i18n';
import { aggregateThreatFromPeers } from '@/shared/scan/aggregate-threat';
import { peerSlotStatus } from '@/shared/scan/peer-status';
import { clearElement, sendToBackground } from '@/ui/popup/helpers';
import { applyPeerLookupResponse } from '@/ui/popup/helpers/peer-lookup';
import { popupState, type ScanResultPayload } from '@/ui/popup/state';

import { getSelectedPeerId } from './peer-shell';

async function rerenderResult(payload: ScanResultPayload): Promise<void> {
  // Dynamic import avoids peer-retry ↔ render-card ↔ threat cycle.
  const { renderResult } = await import('../render-card');
  renderResult(payload, { preserveScroll: true });
}

const RETRY_BTN_CLASS = 'btn-peer-retry';
const inFlight = new Set<string>();

const IOC_KINDS = new Set(['ip', 'domain', 'url', 'file']);

/** Scoped to the shown result: a retry left running for another IOC must not block this one. */
function inFlightKey(payload: ScanResultPayload | null | undefined, peerId: string): string {
  return [popupState.scanSessionId, payload?.iocKind, payload?.ioc, peerId].join('|');
}

/** Error-only retry — not disabled/skipped/pending; requires ioc + kind. */
export function canRetryPeer(
  payload: ScanResultPayload | null | undefined,
  peerId: string,
): boolean {
  if (!payload || !peerId) return false;
  if (inFlight.has(inFlightKey(payload, peerId))) return true; // still show control while busy
  const status = peerSlotStatus(payload, peerId);
  if (status !== 'error') return false;
  const ioc = String(payload.ioc ?? '').trim();
  const kind = String(payload.iocKind ?? '');
  return ioc.length > 0 && IOC_KINDS.has(kind);
}

function stampPeerPending(payload: ScanResultPayload, peerId: string): void {
  const prevSlots = payload.peerSlots ?? {};
  const prev = prevSlots[peerId] ?? {};
  payload.peerSlots = {
    ...prevSlots,
    [peerId]: {
      ...prev,
      status: 'pending',
      error: undefined,
      errorKey: undefined,
      errorVars: undefined,
    },
  };

  const presentation = payload.presentation;
  if (presentation?.cards?.length) {
    const cards = presentation.cards.map((card) =>
        card.id === peerId
          ? {
              ...card,
              status: 'pending',
              error: undefined,
              errorKey: undefined,
              errorVars: undefined,
            }
          : card,
    );
    // "Clean" is not final while a peer is being asked again.
    const aggregateThreat = aggregateThreatFromPeers(String(payload.iocKind ?? ''), cards) || 'unknown';
    payload.presentation = { ...presentation, cards, aggregateThreat };
    payload.threatLevel = aggregateThreat;
  }
}

function syncRetryButtonLabel(btn: HTMLButtonElement, peerId: string): void {
  const busy = inFlight.has(inFlightKey(popupState.lastResultPayload, peerId));
  btn.disabled = busy;
  btn.setAttribute('aria-busy', busy ? 'true' : 'false');
  btn.textContent = busy ? t('resultPeerRetryBusy') : t('resultPeerRetry');
}

/** Ensure a single retry control in the detail-actions strip. */
export function ensurePeerRetryButton(host: HTMLElement, peerId: string): HTMLButtonElement {
  let btn = host.querySelector<HTMLButtonElement>(`:scope > .${RETRY_BTN_CLASS}`);
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn btn-secondary btn-small ${RETRY_BTN_CLASS}`;
    btn.dataset.peerRetry = peerId;
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      void retryPeerLookup(peerId);
    });
    host.appendChild(btn);
  } else {
    btn.dataset.peerRetry = peerId;
    btn.className = `btn btn-secondary btn-small ${RETRY_BTN_CLASS}`;
  }
  syncRetryButtonLabel(btn, peerId);
  return btn;
}

export function removePeerRetryButton(host: HTMLElement): void {
  host.querySelectorAll(`:scope > .${RETRY_BTN_CLASS}`).forEach((el) => el.remove());
}

/**
 * After peer cards render / selection change — mount Retry in
 * `#result-peer-detail-retry` for the selected error peer only.
 */
export function syncPeerRetryButtons(payload: ScanResultPayload): void {
  // Drop any legacy body-mounted retries from earlier builds.
  document
    .querySelectorAll(`.result-threat-collapsible-body > .${RETRY_BTN_CLASS}`)
    .forEach((el) => el.remove());

  const actions = document.getElementById('result-peer-detail-actions');
  const host = document.getElementById('result-peer-detail-retry');
  if (!actions || !host) {
    return;
  }

  const peerId = getSelectedPeerId();
  if (peerId && canRetryPeer(payload, peerId)) {
    ensurePeerRetryButton(host, peerId);
    host.hidden = false;
  } else {
    clearElement(host);
    host.hidden = true;
  }

  const report = document.getElementById('result-peer-detail-report');
  const reportHidden = !report || report.hidden;
  actions.hidden = host.hidden && reportHidden;
}

/** User-initiated single-peer lookup; updates presentation/peerSlots then re-renders. */
export async function retryPeerLookup(peerId: string): Promise<void> {
  const payload = popupState.lastResultPayload;
  const key = inFlightKey(payload, peerId);
  if (!payload || !canRetryPeer(payload, peerId) || inFlight.has(key)) {
    return;
  }

  const ioc = String(payload.ioc ?? '').trim();
  const iocKind = String(payload.iocKind ?? '') as 'ip' | 'domain' | 'url' | 'file';
  if (!IOC_KINDS.has(iocKind)) {
    return;
  }

  const sessionAtStart = popupState.scanSessionId;
  inFlight.add(key);
  stampPeerPending(payload, peerId);
  await rerenderResult(payload);

  try {
    const res = await sendToBackground<RunIntegrationLookupResponse>('RUN_INTEGRATION_LOOKUP', {
      integrationId: peerId,
      ioc,
      iocKind,
    });

    const stillSame =
      sessionAtStart === popupState.scanSessionId &&
      popupState.lastResultPayload?.ioc === ioc &&
      popupState.lastResultPayload?.iocKind === iocKind;
    if (!stillSame) {
      return;
    }

    const current = popupState.lastResultPayload;
    if (!current) {
      return;
    }
    applyPeerLookupResponse(current as unknown as Record<string, unknown>, {
      ...res,
      integrationId: res.integrationId || peerId,
    });
    await rerenderResult(current);
  } catch {
    const stillSame =
      sessionAtStart === popupState.scanSessionId &&
      popupState.lastResultPayload?.ioc === ioc &&
      popupState.lastResultPayload?.iocKind === iocKind;
    if (!stillSame || !popupState.lastResultPayload) {
      return;
    }
    applyPeerLookupResponse(popupState.lastResultPayload as unknown as Record<string, unknown>, {
      ok: false,
      integrationId: peerId,
      status: 'error',
      errorKey: 'errorScanFailed',
      error: 'retry_failed',
    });
    await rerenderResult(popupState.lastResultPayload);
  } finally {
    inFlight.delete(key);
    if (popupState.lastResultPayload) {
      syncPeerRetryButtons(popupState.lastResultPayload);
    }
  }
}

/** Test helper — clear in-flight set. */
export function resetPeerRetryForTests(): void {
  inFlight.clear();
}
