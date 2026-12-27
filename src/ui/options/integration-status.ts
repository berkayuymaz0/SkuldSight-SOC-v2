// Options — entegrasyon bağlantı durumu, kota ve sekme uyarı rozeti.
// ADR-012: raw key material UI'da storageGet edilmez — HAS_API_KEY + test mesajları.

import { isErrorMessageKey } from '@/i18n/error-keys';
import { sendMessage } from '@/messaging/protocol';

import { isVtQuotaLow } from '@/shared/vt-quota';

import { dom } from './state';
import { t } from './settings';

export type IntegrationHealth = 'not_configured' | 'expired' | 'checking' | 'ok' | 'bad';

interface IntegrationSnapshot {
  health: IntegrationHealth;
}

/** What TEST_INTEGRATION_CONNECTION answers. */
export type ConnectionTestResult =
  | { ok?: boolean; username?: string; usernameUnverified?: boolean; error?: string; errorKey?: string }
  | null
  | undefined;

let vtSnapshot: IntegrationSnapshot = { health: 'not_configured' };
let abuseSnapshot: IntegrationSnapshot = { health: 'not_configured' };
let urlscanSnapshot: IntegrationSnapshot = { health: 'not_configured' };
let otxSnapshot: IntegrationSnapshot = { health: 'not_configured' };
let abusechSnapshot: IntegrationSnapshot = { health: 'not_configured' };

/**
 * Refreshes overlap (key form, storage listener, explicit test). Each one takes a
 * ticket; only the newest may write, so a slow old answer cannot replace a new one.
 */
const tickets: Record<TestedId, number> = { vt: 0, abuse: 0, urlscan: 0 };

function takeTicket(id: TestedId): () => boolean {
  const mine = ++tickets[id];
  return () => tickets[id] === mine;
}

async function readKeyPresence(
  integrationId: string,
): Promise<{ hasKey?: boolean; expired?: boolean } | null> {
  try {
    return (await sendMessage('HAS_API_KEY', { integrationId })) ?? null;
  } catch (err) {
    console.error('[SkuldSight:options:keyPresence]', err instanceof Error ? err.name : 'Error');
    return null;
  }
}

type TestedId = 'vt' | 'abuse' | 'urlscan';

const TEXT_KEYS = {
  vt: { fail: 'popupConnFail', ok: 'popupConnOk', none: 'optStatusNotConfigured' },
  abuse: { fail: 'toastAbuseTestFail', ok: 'toastAbuseTestOk', none: 'optStatusAbuseOptional' },
  urlscan: { fail: 'toastUrlscanTestFail', ok: 'toastUrlscanTestOk', none: 'optStatusUrlscanOptional' },
} as const;

/** The reason in the UI language; the provider's own English text is never shown. */
export function connectionErrorText(id: TestedId, res: ConnectionTestResult): string {
  if (res?.error === 'no_api_key') return t('optTestErrNoKey');
  if (res?.error === 'unauthorized') return t('optTestErrUnauthorized');
  if (res?.error === 'http_429') return t('errorVtRateLimit');
  if (isErrorMessageKey(res?.errorKey)) {
    const text = t(res.errorKey!);
    // The test answer carries no values, so a text with an open {placeholder} is no use.
    if (!/\{\w+\}/.test(text)) return text;
  }
  const status = /^http_(\d{3})$/.exec(res?.error ?? '')?.[1];
  return status ? `${t(TEXT_KEYS[id].fail)} (HTTP ${status})` : t(TEXT_KEYS[id].fail);
}

/** Last text writer per element, so a language change can repaint without a new API call. */
const paintedStatus = new Map<HTMLElement, () => void>();
let paintedQuota: { remaining: number; allowed: number } | null = null;

function applyStatusEl(
  el: HTMLElement | null,
  health: IntegrationHealth,
  getText: () => string,
): void {
  if (!el) {
    return;
  }
  paintedStatus.set(el, () => applyStatusEl(el, health, getText));
  const text = getText();
  el.hidden = false;
  el.textContent = text;
  el.className = 'conn-status';
  if (health === 'checking') {
    el.classList.add('conn-status-checking');
  } else if (health === 'ok') {
    el.classList.add('conn-status-ok');
  } else if (health === 'expired') {
    el.classList.add('conn-status-warn');
  } else if (health === 'bad') {
    el.classList.add('conn-status-bad');
  } else {
    el.classList.add('conn-status-muted');
  }
}

function applyQuotaHint(quota: { remaining: number; allowed: number } | null): void {
  paintedQuota = quota;
  const text = quota ? t('vtQuotaDaily', quota) : '';
  const low = !!quota && isVtQuotaLow(quota.remaining, quota.allowed);
  if (!dom.vtQuotaHint) {
    return;
  }
  if (!text) {
    dom.vtQuotaHint.hidden = true;
    dom.vtQuotaHint.textContent = '';
    dom.vtQuotaHint.classList.remove('is-quota-low');
    return;
  }
  dom.vtQuotaHint.hidden = false;
  dom.vtQuotaHint.textContent = text;
  dom.vtQuotaHint.classList.toggle('is-quota-low', low);
  if (low) {
    dom.vtQuotaHint.title = t('vtQuotaLowWarning');
  } else {
    dom.vtQuotaHint.removeAttribute('title');
  }
}

/** Panels that write their own status line (OTX, abuse.ch) register how to redraw it. */
export function registerStatusRepaint(el: HTMLElement, paint: () => void): void {
  paintedStatus.set(el, paint);
}

/** Dil değişince bilinen durumları ve kotayı yeni dilde yazar; bağlantıyı yeniden sınamaz. */
export function repaintIntegrationStatuses(): void {
  for (const paint of paintedStatus.values()) paint();
  applyQuotaHint(paintedQuota);
}

function peerNeedsAlert(health: IntegrationHealth): boolean {
  return health === 'expired' || health === 'bad';
}

/** Entegrasyonlar sekmesindeki uyarı rozetini günceller. */
export function updateIntegrationTabBadge(): void {
  const btn = dom.tabIntegrations;
  if (!btn) {
    return;
  }
  const vtNeeds =
    vtSnapshot.health === 'not_configured' ||
    vtSnapshot.health === 'expired' ||
    vtSnapshot.health === 'bad';
  const abuseNeeds = peerNeedsAlert(abuseSnapshot.health);
  const urlscanNeeds = peerNeedsAlert(urlscanSnapshot.health);
  const otxNeeds = peerNeedsAlert(otxSnapshot.health);
  const abusechNeeds = peerNeedsAlert(abusechSnapshot.health);
  btn.classList.toggle(
    'has-tab-alert',
    vtNeeds || abuseNeeds || urlscanNeeds || otxNeeds || abusechNeeds,
  );
}

/** OTX panel status → Integrations tab badge. */
export function setOtxIntegrationHealth(health: IntegrationHealth): void {
  otxSnapshot = { health };
  updateIntegrationTabBadge();
}

/** abuse.ch panel status → Integrations tab badge (any source tone). */
export function setAbusechIntegrationHealth(health: IntegrationHealth): void {
  abusechSnapshot = { health };
  updateIntegrationTabBadge();
}

function statusElement(id: TestedId): HTMLElement | null {
  if (id === 'vt') return dom.vtIntegrationStatus;
  return id === 'abuse' ? dom.abuseIntegrationStatus : dom.urlscanIntegrationStatus;
}

function setStatus(id: TestedId, health: IntegrationHealth, getText: () => string): void {
  if (id === 'vt') vtSnapshot = { health };
  else if (id === 'abuse') abuseSnapshot = { health };
  else urlscanSnapshot = { health };
  draftShown.delete(id);
  applyStatusEl(statusElement(id), health, getText);
  updateIntegrationTabBadge();
}

/** Shows what is known about the saved key without contacting the provider. */
async function showKeyPresence(id: TestedId, isLatest: () => boolean): Promise<boolean> {
  const presence = await readKeyPresence(id);
  if (!isLatest()) {
    return false;
  }
  if (!presence) {
    setStatus(id, 'bad', () => t(TEXT_KEYS[id].fail));
    return false;
  }
  if (!presence.hasKey) {
    if (presence.expired) setStatus(id, 'expired', () => t('optStatusKeyExpired'));
    else setStatus(id, 'not_configured', () => t(TEXT_KEYS[id].none));
    return false;
  }
  return true;
}

/** Account name behind the key, or a note that the one typed in Options is not its owner. */
export const vtAccountText = (res: ConnectionTestResult): string =>
  res?.username ?? (res?.usernameUnverified ? t('vtUsernameUnverified') : '');

const vtOkText = (res: ConnectionTestResult) => () =>
  [t('popupConnOk'), vtAccountText(res)].filter(Boolean).join(' · ');

/** VirusTotal is tested live on open because the same answer brings the remaining quota. */
export async function refreshVtIntegrationStatus(): Promise<void> {
  const isLatest = takeTicket('vt');
  if (!(await showKeyPresence('vt', isLatest))) {
    if (isLatest()) applyQuotaHint(null);
    return;
  }
  setStatus('vt', 'checking', () => t('popupConnChecking'));
  applyQuotaHint(null);
  let res: ConnectionTestResult = null;
  try {
    res = await sendMessage('TEST_INTEGRATION_CONNECTION', { integrationId: 'vt' });
  } catch (err) {
    console.error('[SkuldSight:options:vtStatus]', err instanceof Error ? err.name : 'Error');
  }
  if (!isLatest()) {
    return;
  }
  if (!res?.ok) {
    if (res?.error === 'no_api_key') setStatus('vt', 'not_configured', () => t(TEXT_KEYS.vt.none));
    else setStatus('vt', 'bad', () => connectionErrorText('vt', res));
    return;
  }
  setStatus('vt', 'ok', vtOkText(res));
  try {
    const q = await sendMessage('GET_VT_QUOTAS', undefined);
    if (isLatest() && q?.ok && q.daily && (q.daily.allowed ?? 0) > 0) {
      applyQuotaHint({ remaining: q.daily.remaining ?? 0, allowed: q.daily.allowed ?? 0 });
    }
  } catch {
    // optional
  }
}

/** AbuseIPDB and URLScan tests spend quota, so opening the page only looks for a saved key. */
async function refreshPresenceOnly(id: 'abuse' | 'urlscan'): Promise<void> {
  if (await showKeyPresence(id, takeTicket(id))) {
    setStatus(id, 'ok', () => t('optStatusConfiguredTestOnDemand'));
  }
}

export function refreshAbuseIntegrationStatus(): Promise<void> {
  return refreshPresenceOnly('abuse');
}

export function refreshUrlscanIntegrationStatus(): Promise<void> {
  return refreshPresenceOnly('urlscan');
}

const REFRESH: Record<TestedId, () => Promise<void>> = {
  vt: refreshVtIntegrationStatus,
  abuse: refreshAbuseIntegrationStatus,
  urlscan: refreshUrlscanIntegrationStatus,
};

/** Status lines that currently describe a typed, unsaved key. */
const draftShown = new Set<TestedId>();

/**
 * Shows the outcome of the Test button. A typed key is only a draft: its result says
 * nothing about the saved key, so the tab badge and the setup steps stay as they are.
 */
export function showConnectionTestResult(
  id: TestedId,
  res: ConnectionTestResult,
  isDraft: boolean,
): void {
  takeTicket(id);
  if (!isDraft) {
    if (res?.ok) setStatus(id, 'ok', id === 'vt' ? vtOkText(res) : () => t(TEXT_KEYS[id].ok));
    else if (res?.error === 'no_api_key') setStatus(id, 'not_configured', () => t(TEXT_KEYS[id].none));
    else setStatus(id, 'bad', () => connectionErrorText(id, res));
    return;
  }
  draftShown.add(id);
  if (res?.ok) {
    applyStatusEl(statusElement(id), 'expired', () => t('optStatusDraftOk'));
  } else {
    applyStatusEl(statusElement(id), 'bad', () =>
      t('optStatusDraftBad', { reason: connectionErrorText(id, res) }),
    );
  }
}

/** The tested draft was edited or removed: its result no longer applies. */
export function forgetDraftTestResult(id: TestedId): void {
  if (draftShown.delete(id)) void REFRESH[id]();
}

/** Sayfa yüklenince key durumlarını paralel yeniler. */
export async function refreshAllIntegrationStatuses(): Promise<void> {
  await Promise.all([
    refreshVtIntegrationStatus(),
    refreshAbuseIntegrationStatus(),
    refreshUrlscanIntegrationStatus(),
  ]);
}
