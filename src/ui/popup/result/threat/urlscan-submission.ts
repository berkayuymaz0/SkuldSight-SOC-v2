// URLScan.io submission controller — poll/messaging state for the popup card.

import type {
  GetUrlscanScanResultResponse,
  SubmitUrlscanScanResponse,
} from '@/messaging/protocol';
import { sendToBackground } from '@/ui/popup/helpers';
import { logPopupError } from '@/ui/popup/helpers/safe-log';
import { popupState, type ScanResultPayload } from '@/ui/popup/state';

import { selectPeerSlot } from './peer-shell';

const URLSCAN_INITIAL_POLL_MS = 30_000;
const URLSCAN_POLL_INTERVAL_MS = 10_000;
const URLSCAN_MAX_POLL_ATTEMPTS = 6;
const URLSCAN_SUBMISSION_STATE_MAX = 10;

export type UrlscanSubmissionPhase =
  | 'submitting'
  | 'pending'
  | 'checking'
  | 'slow'
  | 'error'
  | 'complete';

export type UrlscanSubmissionUiState = {
  phase: UrlscanSubmissionPhase;
  uuid?: string;
  resultUrl?: string;
  visibility?: 'public' | 'unlisted' | 'private';
  reused?: boolean;
  attempts: number;
  timer?: number;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
  result?: Record<string, unknown>;
  sessionId?: number;
};

const submissionUiState = new Map<string, UrlscanSubmissionUiState>();
let activeSubmissionKey = '';
let completedResultHandler: ((result: Record<string, unknown>) => void) | undefined;
let renderActiveSubmission:
  | ((key: string, payload: ScanResultPayload) => void)
  | undefined;

export function setUrlscanCompletedResultHandler(
  handler: (result: Record<string, unknown>) => void,
): void {
  completedResultHandler = handler;
}

/** Wire the DOM view so poll/submit can re-render without importing render-urlscan. */
export function bindUrlscanSubmissionRenderer(
  render: (key: string, payload: ScanResultPayload) => void,
): void {
  renderActiveSubmission = render;
}

export function submissionKey(payload: ScanResultPayload): string {
  const kind = String(payload.iocKind || '');
  const ioc = String(payload.ioc || '').trim();
  return (kind === 'domain' || kind === 'url') && ioc ? `${kind}:${ioc}` : '';
}

export function getActiveSubmissionKey(): string {
  return activeSubmissionKey;
}

export function setActiveSubmissionKey(key: string): void {
  activeSubmissionKey = key;
}

export function getSubmissionState(key: string): UrlscanSubmissionUiState | undefined {
  return submissionUiState.get(key);
}

function putSubmissionState(key: string, value: UrlscanSubmissionUiState): void {
  submissionUiState.delete(key);
  submissionUiState.set(key, value);
  while (submissionUiState.size > URLSCAN_SUBMISSION_STATE_MAX) {
    const oldest = submissionUiState.keys().next().value as string | undefined;
    if (!oldest) break;
    const removed = submissionUiState.get(oldest);
    if (removed?.timer != null) window.clearTimeout(removed.timer);
    submissionUiState.delete(oldest);
  }
}

export function deleteSubmissionState(key: string): void {
  const removed = submissionUiState.get(key);
  if (removed?.timer != null) window.clearTimeout(removed.timer);
  submissionUiState.delete(key);
}

export function consumeCompletedResultHandler(
  result: Record<string, unknown>,
): boolean {
  if (!completedResultHandler) return false;
  completedResultHandler(result);
  return true;
}

function notifySubmissionView(key: string, payload: ScanResultPayload): void {
  renderActiveSubmission?.(key, payload);
}

function scheduleSubmittedScanPoll(
  key: string,
  payload: ScanResultPayload,
  delayMs: number,
): void {
  const current = submissionUiState.get(key);
  if (!current?.uuid || current.timer != null || current.phase === 'complete') return;
  current.timer = window.setTimeout(() => {
    const state = submissionUiState.get(key);
    if (!state?.uuid) return;
    state.timer = undefined;
    state.phase = 'checking';
    putSubmissionState(key, state);
    notifySubmissionView(key, payload);

    void sendToBackground<GetUrlscanScanResultResponse>('GET_URLSCAN_SCAN_RESULT', {
      uuid: state.uuid,
    })
      .then((response) => {
        const latest = submissionUiState.get(key);
        if (latest !== state) return;
        if (!response.ok) {
          putSubmissionState(key, {
            ...latest,
            phase: 'error',
            errorKey: response.errorKey,
            errorVars: response.errorVars,
          });
          notifySubmissionView(key, payload);
          return;
        }
        if (response.status === 'complete') {
          putSubmissionState(key, {
            ...latest,
            phase: 'complete',
            result: response.result,
          });
          notifySubmissionView(key, payload);
          return;
        }

        const attempts = latest.attempts + 1;
        const slow = attempts >= URLSCAN_MAX_POLL_ATTEMPTS;
        putSubmissionState(key, {
          ...latest,
          attempts,
          phase: slow ? 'slow' : 'pending',
        });
        notifySubmissionView(key, payload);
        if (!slow) scheduleSubmittedScanPoll(key, payload, URLSCAN_POLL_INTERVAL_MS);
      })
      .catch((err) => {
        logPopupError('popup:urlscan:poll', err);
        const latest = submissionUiState.get(key);
        if (latest !== state) return;
        putSubmissionState(key, {
          ...latest,
          phase: 'error',
          errorKey: 'errorUrlscanUnavailable',
        });
        notifySubmissionView(key, payload);
      });
  }, delayMs);
  putSubmissionState(key, current);
}

export function startUrlscanSubmission(
  key: string,
  payload: ScanResultPayload,
  ioc: string,
  kind: string,
): void {
  const existing = submissionUiState.get(key);
  if (existing && ['submitting', 'pending', 'checking'].includes(existing.phase)) return;
  selectPeerSlot('urlscan');
  // Ensure poll/submit notifies can paint before the first cards render sets the key.
  setActiveSubmissionKey(key);
  const next: UrlscanSubmissionUiState = {
    phase: 'submitting',
    attempts: 0,
    sessionId: popupState.scanSessionId,
  };
  putSubmissionState(key, next);
  notifySubmissionView(key, payload);

  void sendToBackground<SubmitUrlscanScanResponse>('SUBMIT_URLSCAN_SCAN', {
    ioc,
    iocKind: kind,
  })
    .then((response) => {
      if (submissionUiState.get(key) !== next) return;
      if (!response.ok) {
        putSubmissionState(key, {
          sessionId: next.sessionId,
          phase: 'error',
          attempts: 0,
          errorKey: response.errorKey,
          errorVars: response.errorVars,
        });
        notifySubmissionView(key, payload);
        return;
      }
      const pending: UrlscanSubmissionUiState = {
        sessionId: next.sessionId,
        phase: 'pending',
        attempts: 0,
        uuid: response.uuid,
        resultUrl: response.resultUrl,
        visibility: response.visibility,
        reused: response.reused,
      };
      putSubmissionState(key, pending);
      notifySubmissionView(key, payload);
      scheduleSubmittedScanPoll(key, payload, URLSCAN_INITIAL_POLL_MS);
    })
    .catch((err) => {
      logPopupError('popup:urlscan:submit', err);
      if (submissionUiState.get(key) !== next) return;
      putSubmissionState(key, {
        sessionId: next.sessionId,
        phase: 'error',
        attempts: 0,
        errorKey: 'errorUrlscanUnavailable',
      });
      notifySubmissionView(key, payload);
    });
}

export function retryUrlscanSubmissionCheck(
  key: string,
  payload: ScanResultPayload,
): void {
  const latest = submissionUiState.get(key);
  if (!latest) return;
  latest.phase = 'pending';
  latest.attempts = 0;
  putSubmissionState(key, latest);
  scheduleSubmittedScanPoll(key, payload, 0);
  notifySubmissionView(key, payload);
}

export function resetUrlscanSubmissionUiForTests(): void {
  for (const state of submissionUiState.values()) {
    if (state.timer != null) window.clearTimeout(state.timer);
  }
  submissionUiState.clear();
  activeSubmissionKey = '';
}
