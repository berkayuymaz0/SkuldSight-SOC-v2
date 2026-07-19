// Background mesajlarının hangi gönderenden kabul edileceğini ve content scan isteklerini sınırlar.
// Port bağlantıları ile tekli/toplu scan mesajları için boyut ve rate limit guard'ları burada tanımlıdır.

import type { Runtime } from 'webextension-polyfill';

export const ALLOWED_PORTS = new Set(['vt-single', 'vt-batch']);
export const MAX_MESSAGE_TYPE_LEN = 64;
export const MAX_SCAN_PAYLOAD_LEN = 4096;
export const MAX_BATCH_LINES = 250;
export const MAX_BATCH_LINE_LEN = 4096;
export const CONTENT_SCAN_RATE_LIMIT = 10;
export const CONTENT_SCAN_WINDOW_MS = 60_000;

const contentScanTimestamps = new Map<number, number[]>();

/** WXT giriş sayfaları (popup.html, sidepanel.html, options.html). */
const POPUP_PATH = '/popup.html';
const OPTIONS_PATH = '/options.html';
const SIDEPANEL_PATH = '/sidepanel.html';

export type SenderContext = 'content' | 'popup' | 'options' | 'extension' | 'unknown';

export const MESSAGE_CONTEXT_MATRIX: Record<string, SenderContext[]> = {
  GET_CONTENT_SETTINGS: ['content', 'popup', 'options'],
  GET_QUEUE: ['content', 'popup', 'options'],
  GET_NEWS: ['popup', 'options'],
  REFRESH_NEWS: ['popup', 'options'],
  GET_RECENT_HISTORY: ['popup', 'options'],
  GET_BATCH_HISTORY: ['popup', 'options'],
  SAVE_BATCH_HISTORY: ['popup', 'options'],
  CLEAR_HISTORY_SECTION: ['popup', 'options'],
  VT_REANALYZE: ['popup', 'options'],
  GET_VT_QUOTAS: ['popup', 'options'],
  TEST_INTEGRATION_CONNECTION: ['popup', 'options'],
  RUN_INTEGRATION_LOOKUP: ['popup', 'options'],
  APPLY_UI_MODE: ['popup', 'options'],
  CLEAR_SCAN_CACHE: ['options'],
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Gönderen URL'sinin kendi eklenti origin'i + beklenen pathname ile eşleşmesini doğrular. */
function isOwnExtensionPageUrl(urlStr: string, pathSuffix: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'chrome-extension:' && parsed.protocol !== 'moz-extension:') {
      return false;
    }
    if (parsed.hostname !== chrome.runtime.id) {
      return false;
    }
    return parsed.pathname === pathSuffix || parsed.pathname.endsWith(pathSuffix);
  } catch {
    return false;
  }
}

/** Mesajı gönderen sekme veya sayfanın bağlamını (popup, content vb.) belirler. */
export function getSenderContext(sender: Runtime.MessageSender | undefined): SenderContext {
  if (!sender || typeof sender !== 'object') {
    return 'unknown';
  }
  const url = String(sender.url ?? '');
  if (isOwnExtensionPageUrl(url, POPUP_PATH) || isOwnExtensionPageUrl(url, SIDEPANEL_PATH)) {
    return 'popup';
  }
  if (isOwnExtensionPageUrl(url, OPTIONS_PATH)) {
    return 'options';
  }
  if (sender.tab?.url && /^https:\/\//i.test(String(sender.tab.url))) {
    return 'content';
  }
  if (!sender.tab) {
    try {
      const parsed = new URL(url);
      if (
        (parsed.protocol === 'chrome-extension:' || parsed.protocol === 'moz-extension:') &&
        parsed.hostname === chrome.runtime.id
      ) {
        return 'extension';
      }
    } catch {
      /* ignore */
    }
  }
  return 'unknown';
}

/** Gönderenin bu extension'dan geldiğini doğrular. */
export function isTrustedRuntimeSender(sender: Runtime.MessageSender | undefined): boolean {
  if (!sender || typeof sender !== 'object') {
    return false;
  }
  return sender.id === chrome.runtime.id;
}

/** Gönderenin popup veya options sayfası olduğunu kontrol eder. */
export function isTrustedExtensionPageSender(sender: Runtime.MessageSender | undefined): boolean {
  const ctx = getSenderContext(sender);
  return ctx === 'popup' || ctx === 'options';
}

/** Gönderenin HTTPS sayfasındaki content script olduğunu kontrol eder. */
export function isTrustedContentSender(sender: Runtime.MessageSender | undefined): boolean {
  return getSenderContext(sender) === 'content';
}

/** Mesaj tipinin bu gönderen bağlamına izin verilip verilmediğini matristen kontrol eder. */
export function isMessageAllowedForSender(
  messageType: string,
  sender: Runtime.MessageSender | undefined,
): boolean {
  const allowed = MESSAGE_CONTEXT_MATRIX[String(messageType || '')];
  if (!allowed) {
    return false;
  }
  const ctx = getSenderContext(sender);
  return allowed.includes(ctx);
}

/** vt-single veya vt-batch port bağlantısına gönderenin yetkili olup olmadığını değerlendirir. */
export function canConnectPort(
  portName: string,
  sender: Runtime.MessageSender | undefined,
): boolean {
  if (!isTrustedRuntimeSender(sender)) {
    return false;
  }
  if (portName === 'vt-batch') {
    return isTrustedExtensionPageSender(sender);
  }
  if (portName === 'vt-single') {
    return isTrustedExtensionPageSender(sender) || isTrustedContentSender(sender);
  }
  return false;
}

/** Port adının izin verilen vt-single/vt-batch listesinde olup olmadığını kontrol eder. */
export function isKnownPortName(name: string): boolean {
  return ALLOWED_PORTS.has(String(name || ''));
}

function pruneContentScanTimestamps(list: number[], now: number): number[] {
  const cutoff = now - CONTENT_SCAN_WINDOW_MS;
  return list.filter((ts) => ts > cutoff);
}

/** Sekme başına dakikadaki content scan isteği sayısını sınırlar; aşımda hata anahtarı döner. */
export function checkContentScanRateLimit(
  tabId: number,
): { ok: true } | { ok: false; errorKey: string } {
  const id = Number(tabId) || 0;
  if (id <= 0) {
    return { ok: false, errorKey: 'errorContentScanRateLimit' };
  }
  const now = Date.now();
  const prev = contentScanTimestamps.get(id) ?? [];
  const recent = pruneContentScanTimestamps(prev, now);
  if (recent.length >= CONTENT_SCAN_RATE_LIMIT) {
    return { ok: false, errorKey: 'errorContentScanRateLimit' };
  }
  recent.push(now);
  contentScanTimestamps.set(id, recent);
  return { ok: true };
}

/** Kapanan sekmenin rate-limit kaydını siler (P6). */
export function clearContentScanRateLimit(tabId: number): void {
  const id = Number(tabId) || 0;
  if (id > 0) {
    contentScanTimestamps.delete(id);
  }
}

/** tabs.onRemoved ile contentScanTimestamps sızıntısını önler. */
export function registerContentScanRateLimitCleanup(): void {
  if (!chrome?.tabs?.onRemoved) {
    return;
  }
  chrome.tabs.onRemoved.addListener((tabId) => {
    clearContentScanRateLimit(tabId);
  });
}

/** Tek IOC scan port mesajı (doğrulanmış). */
export interface SingleScanPortMessage {
  type: 'SCAN_SINGLE';
  payload?: unknown;
  source?: unknown;
  stripNoise?: unknown;
  forceRefresh?: unknown;
}

/** Toplu scan port mesajı (doğrulanmış). */
export interface BatchScanPortMessage {
  type: 'SCAN_BATCH';
  lines: unknown[];
  stripNoise?: unknown;
  skipIntegrationIds?: unknown;
}

/** Tek IOC scan port mesajının tip, boyut ve yapı kurallarına uyduğunu doğrular. */
export function isValidSingleScanMessage(msg: unknown): msg is SingleScanPortMessage {
  if (!isPlainObject(msg)) {
    return false;
  }
  if (typeof msg.type !== 'string' || msg.type.length > MAX_MESSAGE_TYPE_LEN) {
    return false;
  }
  if (msg.type !== 'SCAN_SINGLE') {
    return false;
  }
  const payload = msg.payload != null ? String(msg.payload) : '';
  if (payload.length > MAX_SCAN_PAYLOAD_LEN) {
    return false;
  }
  return true;
}

/** Toplu scan port mesajının satır sayısı ve satır uzunluğu limitlerine uyduğunu doğrular. */
export function isValidBatchScanMessage(msg: unknown): msg is BatchScanPortMessage {
  if (!isPlainObject(msg)) {
    return false;
  }
  if (typeof msg.type !== 'string' || msg.type.length > MAX_MESSAGE_TYPE_LEN) {
    return false;
  }
  if (msg.type !== 'SCAN_BATCH') {
    return false;
  }
  if (!Array.isArray(msg.lines)) {
    return false;
  }
  if (msg.lines.length > MAX_BATCH_LINES) {
    return false;
  }
  for (let i = 0; i < msg.lines.length; i++) {
    if (String(msg.lines[i] ?? '').length > MAX_BATCH_LINE_LEN) {
      return false;
    }
  }
  return true;
}
