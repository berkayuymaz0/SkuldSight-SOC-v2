// URLScan.io tehdit paneli — bölümülü özet + isteğe bağlı screenshot.

import { t } from '@/i18n';
import type {
  GetUrlscanScanResultResponse,
  GetUrlscanScreenshotResponse,
  SubmitUrlscanScanResponse,
} from '@/messaging/protocol';
import { sanitizeUrlscanResultUrl } from '@/shared/integrations/urlscan';
import { getPeerSlot, resolvePeerDetail } from '@/shared/scan/peer-slot-read';
import { shouldShowPeerCard } from '@/shared/scan/presentation';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';
import { applySafeExternalLink, clearElement, sendToBackground } from '@/ui/popup/helpers';
import { dom, popupState, type ScanResultPayload } from '@/ui/popup/state';

import { peerErrorMessage } from './peer-error-message';
import { selectPeerSlot } from './peer-shell';

const URLSCAN_KINDS = new Set(['ip', 'domain', 'url']);
const SCREENSHOT_UI_CACHE_MAX = 3;
const DEFAULT_SEARCH_WINDOW_DAYS = 365;
const URLSCAN_INITIAL_POLL_MS = 30_000;
const URLSCAN_POLL_INTERVAL_MS = 10_000;
const URLSCAN_MAX_POLL_ATTEMPTS = 6;
const URLSCAN_SUBMISSION_STATE_MAX = 10;
const screenshotUiCache = new Map<string, string>();

type UrlscanSubmissionPhase =
  | 'submitting'
  | 'pending'
  | 'checking'
  | 'slow'
  | 'error'
  | 'complete';

type UrlscanSubmissionUiState = {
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

export function setUrlscanCompletedResultHandler(handler: (result: Record<string, unknown>) => void): void {
  completedResultHandler = handler;
}

type DetailRowOptions = {
  isUrl?: boolean;
  emphasis?: boolean;
};

function submissionKey(payload: ScanResultPayload): string {
  const kind = String(payload.iocKind || '');
  const ioc = String(payload.ioc || '').trim();
  return (kind === 'domain' || kind === 'url') && ioc ? `${kind}:${ioc}` : '';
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

function renderActiveSubmission(key: string, payload: ScanResultPayload): void {
  if (activeSubmissionKey === key && dom.resultUrlscanBlock) {
    const state = submissionUiState.get(key);
    if (state?.sessionId !== undefined && state.sessionId !== popupState.scanSessionId) return;
    const current = popupState.lastResultPayload;
    if (current && submissionKey(current) !== key) return;
    if (state?.phase === 'complete' && state.result && completedResultHandler && current) {
      completedResultHandler(state.result);
      return;
    }
    renderUrlscanBlock(current || payload);
  }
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
    renderActiveSubmission(key, payload);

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
          renderActiveSubmission(key, payload);
          return;
        }
        if (response.status === 'complete') {
          putSubmissionState(key, {
            ...latest,
            phase: 'complete',
            result: response.result,
          });
          renderActiveSubmission(key, payload);
          return;
        }

        const attempts = latest.attempts + 1;
        const slow = attempts >= URLSCAN_MAX_POLL_ATTEMPTS;
        putSubmissionState(key, {
          ...latest,
          attempts,
          phase: slow ? 'slow' : 'pending',
        });
        renderActiveSubmission(key, payload);
        if (!slow) scheduleSubmittedScanPoll(key, payload, URLSCAN_POLL_INTERVAL_MS);
      })
      .catch(() => {
        const latest = submissionUiState.get(key);
        if (latest !== state) return;
        putSubmissionState(key, {
          ...latest,
          phase: 'error',
          errorKey: 'errorUrlscanUnavailable',
        });
        renderActiveSubmission(key, payload);
      });
  }, delayMs);
  putSubmissionState(key, current);
}

export function shouldShowUrlscanCard(payload: ScanResultPayload | null): boolean {
  if (!payload || !URLSCAN_KINDS.has(String(payload.iocKind || ''))) return false;
  return shouldShowPeerCard({
    status: peerSlotStatus(payload, 'urlscan'),
    hasData: resolvePeerDetail(payload, 'urlscan') != null,
    isPendingPeer: isPeerPending(payload, 'urlscan'),
  });
}

export function urlscanSearchWindowDays(detail: Record<string, unknown> | undefined): number {
  const raw = Number(detail?.searchDateLimitDays);
  if (Number.isFinite(raw) && raw > 0) return Math.floor(raw);
  return DEFAULT_SEARCH_WINDOW_DAYS;
}

function classificationLabel(classification: string): string {
  if (classification === 'malicious') return t('urlscanClassificationMalicious');
  if (classification === 'legitimate') return t('urlscanClassificationLegitimate');
  return t('urlscanClassificationUnknown');
}

function firstBrand(latest: Record<string, unknown> | undefined): string {
  if (!Array.isArray(latest?.brands)) return '';
  for (const item of latest.brands) {
    const text = String(item || '').trim();
    if (text) return text.slice(0, 40);
  }
  return '';
}

/** Grid chip text for URLScan peer (pending/error/empty/hit). */
export function urlscanChipSummary(payload: ScanResultPayload): string {
  const status = peerSlotStatus(payload, 'urlscan');
  if (status === 'pending' || isPeerPending(payload, 'urlscan')) return '…';
  const detail = resolvePeerDetail(payload, 'urlscan');
  if (!detail) return '—';
  if (detail.ok !== true || status === 'error') {
    const slot = getPeerSlot(payload, 'urlscan');
    const errorKey =
      (typeof detail.errorKey === 'string' ? detail.errorKey : undefined) || slot?.errorKey;
    return errorKey && t(errorKey) !== errorKey ? t(errorKey, slot?.errorVars) : t('resultProvStatusError');
  }
  if (detail.found !== true) return t('urlscanNoDataShort');

  const classification = String(detail.classification || 'unknown');
  const label = classificationLabel(classification);
  const latest =
    detail.latest && typeof detail.latest === 'object'
      ? (detail.latest as Record<string, unknown>)
      : undefined;
  const score = typeof latest?.score === 'number' ? latest.score : null;
  const total = Number(detail.total || 0);

  if (classification === 'malicious' || classification === 'legitimate') {
    if (score != null) return `${label} · ${score}`;
    return `${label} · ${total}`;
  }

  // unknown / unclassified — soften “safe” reading with score, brand, or total
  if (score != null) return `${label} · ${score}`;
  const brand = firstBrand(latest);
  if (brand) return `${label} · ${brand}`;
  return `${label} · ${total}`;
}

export function syncUrlscanCardVisibility(payload: ScanResultPayload | null): void {
  const show = shouldShowUrlscanCard(payload);
  if (dom.resultUrlscanCard) {
    // Selection owns visible state when mounted; only force-hide when not shown.
    if (!show) {
      dom.resultUrlscanCard.hidden = true;
      dom.resultUrlscanCard.setAttribute('aria-hidden', 'true');
    } else {
      dom.resultUrlscanCard.removeAttribute('aria-hidden');
    }
  }
  if (!show) {
    clearElement(dom.resultUrlscanBlock);
  }
}

function appendDetailRow(
  parent: HTMLElement,
  label: string,
  value: string,
  options: DetailRowOptions = {},
): void {
  if (!value) return;
  const row = document.createElement('div');
  row.className = 'usom-detail-row';
  const labelElement = document.createElement('span');
  labelElement.className = 'usom-detail-label';
  labelElement.textContent = label;
  const valueElement = document.createElement('span');
  valueElement.className = 'usom-detail-value';
  if (options.isUrl) valueElement.classList.add('is-url');
  if (options.emphasis) valueElement.classList.add('is-emphasis');
  valueElement.textContent = value;
  if (options.isUrl || value.length > 48) {
    valueElement.title = value;
  }
  row.append(labelElement, valueElement);
  parent.appendChild(row);
}

function formatByteSize(value: unknown): string {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1_024) return `${Math.floor(bytes)} B`;
  if (bytes < 1_048_576) return `${(bytes / 1_024).toFixed(1)} KB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

function stringList(value: unknown): string {
  return Array.isArray(value)
    ? value.map(String).map((item) => item.trim()).filter(Boolean).slice(0, 12).join(', ')
    : '';
}

function formatIsoShort(value: unknown): string {
  return String(value || '').slice(0, 16).replace('T', ' ');
}

function appendSection(
  host: HTMLElement,
  titleKey: 'urlscanSectionVerdict' | 'urlscanSectionPage' | 'urlscanSectionHosting' | 'urlscanSectionTls',
  fill: (grid: HTMLElement) => void,
): void {
  const grid = document.createElement('div');
  grid.className = 'usom-detail-grid';
  fill(grid);
  if (!grid.childElementCount) return;
  const section = document.createElement('section');
  section.className = 'result-urlscan-section';
  const title = document.createElement('h4');
  title.className = 'result-urlscan-section-title';
  title.textContent = t(titleKey);
  section.append(title, grid);
  host.appendChild(section);
}

function cacheScreenshot(uuid: string, dataUrl: string): void {
  screenshotUiCache.delete(uuid);
  screenshotUiCache.set(uuid, dataUrl);
  while (screenshotUiCache.size > SCREENSHOT_UI_CACHE_MAX) {
    const oldest = screenshotUiCache.keys().next().value as string | undefined;
    if (!oldest) break;
    screenshotUiCache.delete(oldest);
  }
}

function renderScreenshotImage(
  host: HTMLElement,
  dataUrl: string,
  domain: string,
): void {
  const title = document.createElement('p');
  title.className = 'result-urlscan-screenshot-title';
  title.textContent = t('urlscanScreenshotTitle');
  const image = document.createElement('img');
  image.className = 'result-urlscan-screenshot-image';
  image.src = dataUrl;
  image.alt = t('urlscanScreenshotAlt', { domain: domain || 'IOC' });
  image.decoding = 'async';
  image.referrerPolicy = 'no-referrer';
  host.replaceChildren(title, image);
}

function appendScreenshotControl(
  parent: HTMLElement,
  latest: Record<string, unknown> | undefined,
): void {
  const uuid = String(latest?.uuid || '').trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(uuid)) {
    return;
  }
  const container = document.createElement('div');
  container.className = 'result-urlscan-screenshot';
  const cached = screenshotUiCache.get(uuid);
  if (cached) {
    renderScreenshotImage(container, cached, String(latest?.domain || ''));
    parent.appendChild(container);
    return;
  }

  const statusId = `urlscan-screenshot-status-${uuid.slice(0, 8)}`;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn btn-secondary result-urlscan-screenshot-button';
  button.textContent = t('urlscanScreenshotLoad');
  button.setAttribute('aria-describedby', statusId);
  const status = document.createElement('p');
  status.id = statusId;
  status.className = 'result-urlscan-screenshot-status';
  status.setAttribute('aria-live', 'polite');
  status.hidden = true;
  button.addEventListener('click', () => {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    status.hidden = false;
    status.textContent = t('urlscanScreenshotLoading');
    void sendToBackground<GetUrlscanScreenshotResponse>('GET_URLSCAN_SCREENSHOT', { uuid })
      .then((response) => {
        if (!container.isConnected) return;
        if (!response.ok) {
          status.textContent = t(response.errorKey);
          return;
        }
        const expectedPrefix = `data:${response.mimeType};base64,`;
        if (!response.dataUrl.startsWith(expectedPrefix)) {
          status.textContent = t('errorUrlscanScreenshotInvalid');
          return;
        }
        cacheScreenshot(uuid, response.dataUrl);
        renderScreenshotImage(container, response.dataUrl, String(latest?.domain || ''));
      })
      .catch(() => {
        if (container.isConnected) status.textContent = t('errorUrlscanUnavailable');
      })
      .finally(() => {
        if (!button.isConnected) return;
        button.disabled = false;
        button.removeAttribute('aria-busy');
      });
  });
  container.append(button, status);
  parent.appendChild(container);
}

function submissionStatusText(state: UrlscanSubmissionUiState): string {
  if (state.phase === 'submitting') return t('urlscanScanSubmitting');
  if (state.phase === 'checking') return t('urlscanScanChecking');
  if (state.phase === 'slow') return t('urlscanScanSlow');
  if (state.phase === 'error') {
    return state.errorKey
      ? t(state.errorKey, state.errorVars)
      : t('errorUrlscanGeneric');
  }
  if (state.phase === 'pending') {
    const visibility =
      state.visibility === 'public'
        ? t('urlscanScanVisibilityPublic')
        : state.visibility === 'private'
          ? t('urlscanScanVisibilityPrivate')
          : t('urlscanScanVisibilityUnlisted');
    const vars = { visibility };
    return state.reused
      ? t('urlscanScanQueuedReused', vars)
      : t('urlscanScanQueued', vars);
  }
  return '';
}

function appendSubmissionControl(
  parent: HTMLElement,
  payload: ScanResultPayload,
  key: string,
  state: UrlscanSubmissionUiState | undefined,
): void {
  const kind = String(payload.iocKind || '');
  const ioc = String(payload.ioc || '').trim();
  if (!key || (kind !== 'domain' && kind !== 'url') || !ioc) return;

  const container = document.createElement('div');
  container.className = 'result-urlscan-submit';

  const offer = document.createElement('p');
  offer.className = 'result-urlscan-submit-offer';
  offer.textContent = t('urlscanScanOffer');
  const privacy = document.createElement('p');
  privacy.className = 'result-urlscan-submit-privacy';
  privacy.textContent = t('urlscanScanPrivacy');
  container.append(offer, privacy);

  const status = document.createElement('div');
  status.className = 'result-urlscan-submit-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.setAttribute('aria-atomic', 'true');
  const inProgress = state?.phase === 'submitting' || state?.phase === 'pending' || state?.phase === 'checking';
  if (inProgress) {
    status.classList.add('is-progress');
    const spinner = document.createElement('span');
    spinner.className = 'result-usom-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    const title = document.createElement('strong');
    title.className = 'result-urlscan-submit-progress-title';
    title.textContent = t('urlscanScanInProgress');
    const detail = document.createElement('span');
    detail.className = 'result-urlscan-submit-progress-detail';
    detail.textContent = submissionStatusText(state);
    const hint = document.createElement('span');
    hint.className = 'result-urlscan-submit-progress-detail';
    hint.textContent = t('urlscanScanWaitHint');
    status.append(spinner, title, detail, hint);
    offer.hidden = true;
    privacy.hidden = true;
  } else if (state) {
    status.textContent = submissionStatusText(state);
    status.classList.toggle('is-error', state.phase === 'error');
    status.hidden = !status.textContent;
  } else {
    status.hidden = true;
  }

  const actions = document.createElement('div');
  actions.className = 'result-urlscan-submit-actions';

  const startScan = (): void => {
    const existing = submissionUiState.get(key);
    if (existing && ['submitting', 'pending', 'checking'].includes(existing.phase)) return;
    if (!window.confirm(t('urlscanScanConfirm', { target: ioc }))) return;
    selectPeerSlot('urlscan');
    const next: UrlscanSubmissionUiState = { phase: 'submitting', attempts: 0, sessionId: popupState.scanSessionId };
    putSubmissionState(key, next);
    renderActiveSubmission(key, payload);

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
          renderActiveSubmission(key, payload);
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
        renderActiveSubmission(key, payload);
        scheduleSubmittedScanPoll(key, payload, URLSCAN_INITIAL_POLL_MS);
      })
      .catch(() => {
        if (submissionUiState.get(key) !== next) return;
        putSubmissionState(key, {
          sessionId: next.sessionId,
          phase: 'error',
          attempts: 0,
          errorKey: 'errorUrlscanUnavailable',
        });
        renderActiveSubmission(key, payload);
      });
  };

  if (!state || state.phase === 'error') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-secondary result-urlscan-submit-button';
    button.textContent = t('urlscanScanStart');
    button.addEventListener('click', startScan);
    actions.appendChild(button);
  }

  if (state?.phase === 'slow' && state.uuid) {
    const checkButton = document.createElement('button');
    checkButton.type = 'button';
    checkButton.className = 'btn btn-secondary result-urlscan-submit-button';
    checkButton.textContent = t('urlscanScanCheckAgain');
    checkButton.addEventListener('click', () => {
      const latest = submissionUiState.get(key);
      if (!latest) return;
      latest.phase = 'pending';
      latest.attempts = 0;
      putSubmissionState(key, latest);
      scheduleSubmittedScanPoll(key, payload, 0);
      renderActiveSubmission(key, payload);
    });
    actions.appendChild(checkButton);
  }

  const safeResultUrl = sanitizeUrlscanResultUrl(state?.resultUrl);
  if (safeResultUrl) {
    const link = document.createElement('a');
    link.className = 'btn btn-secondary result-urlscan-submit-link';
    link.textContent = t('urlscanScanOpen');
    applySafeExternalLink(link, safeResultUrl);
    actions.appendChild(link);
  }

  if (actions.childElementCount > 0) container.appendChild(actions);
  container.prepend(status);
  parent.appendChild(container);
}

export function renderUrlscanBlock(payload: ScanResultPayload): void {
  const host = dom.resultUrlscanBlock;
  if (!host) return;
  const currentSubmissionKey = submissionKey(payload);
  activeSubmissionKey = currentSubmissionKey;
  clearElement(host);
  if (!shouldShowUrlscanCard(payload)) {
    syncUrlscanCardVisibility(payload);
    return;
  }

  if (isPeerPending(payload, 'urlscan')) {
    const loading = document.createElement('div');
    loading.className = 'result-usom-loading';
    const spinner = document.createElement('span');
    spinner.className = 'result-usom-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'result-usom-loading-label';
    label.textContent = t('urlscanChecking');
    loading.append(spinner, label);
    host.appendChild(loading);
    return;
  }

  const baseDetail = resolvePeerDetail(payload, 'urlscan');
  let submission = currentSubmissionKey
    ? submissionUiState.get(currentSubmissionKey)
    : undefined;
  // Search may expose a UUID before the Result API has finished. It must not cancel polling.
  const baseUuid = (baseDetail?.latest as { uuid?: unknown } | undefined)?.uuid;
  if (submission?.phase === 'complete' && baseDetail?.found === true && baseUuid === submission.uuid) {
    if (submission.timer != null) window.clearTimeout(submission.timer);
    submissionUiState.delete(currentSubmissionKey);
    submission = undefined;
  }
  const detail =
    submission?.phase === 'complete' && submission.result
      ? submission.result
      : baseDetail;
  if (submission && submission.phase !== 'complete') {
    appendSubmissionControl(host, payload, currentSubmissionKey, submission);
  }
  if (!detail) return;
  if (detail.ok !== true) {
    const error = document.createElement('p');
    error.className = 'result-usom-note is-error';
    error.setAttribute('role', 'status');
    error.textContent = peerErrorMessage(detail, { fallbackKey: 'urlscanLookupFailed' });
    host.appendChild(error);
    return;
  }
  if (detail.found !== true) {
    const empty = document.createElement('p');
    empty.className = 'result-usom-note';
    empty.setAttribute('role', 'status');
    empty.textContent = t('urlscanNoDataWindow', { days: urlscanSearchWindowDays(detail) });
    host.appendChild(empty);
    if (!submission) appendSubmissionControl(host, payload, currentSubmissionKey, undefined);
    return;
  }

  const classification = String(detail.classification || 'unknown');
  const status = document.createElement('p');
  status.className = 'result-usom-status';
  status.setAttribute('role', 'status');
  if (classification === 'malicious') status.classList.add('is-malicious');
  if (classification === 'legitimate') status.classList.add('is-clean');
  status.textContent = classificationLabel(classification);
  host.appendChild(status);

  const latest =
    detail.latest && typeof detail.latest === 'object'
      ? (detail.latest as Record<string, unknown>)
      : undefined;

  appendSection(host, 'urlscanSectionVerdict', (grid) => {
    if (typeof latest?.score === 'number') {
      appendDetailRow(grid, t('urlscanFieldScore'), String(latest.score));
    }
    appendDetailRow(grid, t('urlscanFieldTotal'), String(detail.total ?? 0));
    appendDetailRow(grid, t('urlscanFieldCategories'), stringList(latest?.categories));
    appendDetailRow(grid, t('urlscanFieldBrands'), stringList(latest?.brands));
    appendDetailRow(grid, t('urlscanFieldScannedAt'), formatIsoShort(latest?.scannedAt));
    appendDetailRow(
      grid,
      t('urlscanFieldSearchWindow'),
      t('urlscanDaysValue', { days: urlscanSearchWindowDays(detail) }),
    );
  });

  const submittedUrl = String(latest?.submittedUrl || '');
  const pageUrl = String(latest?.pageUrl || '');
  const redirected = String(latest?.redirected || '');
  const urlMismatch = !!(submittedUrl && pageUrl && submittedUrl !== pageUrl);

  appendSection(host, 'urlscanSectionPage', (grid) => {
    appendDetailRow(grid, t('urlscanFieldTitle'), String(latest?.title || ''));
    appendDetailRow(grid, t('urlscanFieldDomain'), String(latest?.domain || ''));
    appendDetailRow(grid, t('urlscanFieldSubmittedUrl'), submittedUrl, { isUrl: true });
    appendDetailRow(grid, t('urlscanFieldPageUrl'), pageUrl, {
      isUrl: true,
      emphasis: urlMismatch,
    });
    appendDetailRow(grid, t('urlscanFieldRedirect'), redirected, {
      emphasis: urlMismatch && !!redirected,
    });
    appendDetailRow(grid, t('urlscanFieldHttpStatus'), String(latest?.httpStatus || ''));
    appendDetailRow(grid, t('urlscanFieldTags'), stringList(latest?.tags));
  });

  appendSection(host, 'urlscanSectionHosting', (grid) => {
    appendDetailRow(grid, t('urlscanFieldIp'), String(latest?.ip || ''));
    appendDetailRow(grid, t('urlscanFieldCountry'), String(latest?.country || ''));
    appendDetailRow(
      grid,
      t('urlscanFieldHosting'),
      [latest?.asn, latest?.asnName]
        .map((value) => String(value || '').trim())
        .filter(Boolean)
        .join(' · '),
    );
    appendDetailRow(grid, t('urlscanFieldServer'), String(latest?.server || ''));
    if (typeof latest?.domainAgeDays === 'number') {
      appendDetailRow(
        grid,
        t('urlscanFieldDomainAge'),
        t('urlscanDaysValue', { days: latest.domainAgeDays }),
      );
    }
    if (typeof latest?.requestCount === 'number') {
      appendDetailRow(grid, t('urlscanFieldRequests'), String(latest.requestCount));
    }
    if (typeof latest?.uniqueIpCount === 'number') {
      appendDetailRow(grid, t('urlscanFieldUniqueIps'), String(latest.uniqueIpCount));
    }
    if (typeof latest?.uniqueCountryCount === 'number') {
      appendDetailRow(grid, t('urlscanFieldUniqueCountries'), String(latest.uniqueCountryCount));
    }
  });

  appendSection(host, 'urlscanSectionTls', (grid) => {
    appendDetailRow(grid, t('urlscanFieldTlsIssuer'), String(latest?.tlsIssuer || ''));
    appendDetailRow(grid, t('urlscanFieldTlsValidFrom'), formatIsoShort(latest?.tlsValidFrom));
    if (typeof latest?.tlsValidDays === 'number') {
      appendDetailRow(
        grid,
        t('urlscanFieldTlsValidity'),
        t('urlscanDaysValue', { days: latest.tlsValidDays }),
      );
    }
    if (typeof latest?.tlsAgeDays === 'number') {
      appendDetailRow(
        grid,
        t('urlscanFieldTlsAge'),
        t('urlscanDaysValue', { days: latest.tlsAgeDays }),
      );
    }
  });

  const moreGrid = document.createElement('div');
  moreGrid.className = 'usom-detail-grid';
  appendDetailRow(moreGrid, t('urlscanFieldMethod'), String(latest?.method || ''));
  appendDetailRow(moreGrid, t('urlscanFieldSource'), String(latest?.source || ''));
  appendDetailRow(moreGrid, t('urlscanFieldPtr'), String(latest?.ptr || ''));
  appendDetailRow(moreGrid, t('urlscanFieldDataSize'), formatByteSize(latest?.dataLength));
  if (moreGrid.childElementCount > 0) {
    const more = document.createElement('details');
    more.className = 'result-urlscan-more';
    const summary = document.createElement('summary');
    summary.textContent = t('urlscanMoreSummary');
    more.append(summary, moreGrid);
    host.appendChild(more);
  }

  appendScreenshotControl(host, latest);
  if (submission?.phase === 'complete') {
    const safeResultUrl = sanitizeUrlscanResultUrl(submission.resultUrl);
    if (safeResultUrl) {
      const actions = document.createElement('div');
      actions.className = 'result-urlscan-submit-actions';
      const link = document.createElement('a');
      link.className = 'btn btn-secondary result-urlscan-submit-link';
      link.textContent = t('urlscanScanOpen');
      applySafeExternalLink(link, safeResultUrl);
      actions.appendChild(link);
      host.appendChild(actions);
    }
  }
}

export function resetUrlscanSubmissionUiForTests(): void {
  for (const state of submissionUiState.values()) {
    if (state.timer != null) window.clearTimeout(state.timer);
  }
  submissionUiState.clear();
  activeSubmissionKey = '';
}
