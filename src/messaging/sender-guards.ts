// Background mesajlarının hangi gönderenden kabul edileceğini ve content scan isteklerini sınırlar.
// Port bağlantıları ile tekli/toplu scan mesajları için boyut ve rate limit guard'ları burada tanımlıdır.

import type { Runtime } from 'webextension-polyfill';

import {
  safeParseScanBatchRequest,
  safeParseScanSingleRequest,
  type ScanBatchRequest,
  type ScanSingleRequest,
} from '@/messaging/port-protocol';

export {
  MAX_BATCH_LINE_LEN,
  MAX_BATCH_LINES,
  MAX_SCAN_PAYLOAD_LEN,
} from '@/messaging/port-protocol';

export const ALLOWED_PORTS = new Set(['vt-single', 'vt-batch']);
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
  SAVE_API_KEY: ['options'],
  CLEAR_API_KEY: ['options'],
  HAS_API_KEY: ['popup', 'options'],
  RUN_INTEGRATION_LOOKUP: ['popup', 'options'],
  GET_URLSCAN_SCREENSHOT: ['popup'],
  SUBMIT_URLSCAN_SCAN: ['popup'],
  GET_URLSCAN_SCAN_RESULT: ['popup'],
  APPLY_UI_MODE: ['popup', 'options'],
  SET_CONTENT_PANEL_SCALE: ['content'],
  CLEAR_SCAN_CACHE: ['options'],
  RUN_CONNECTION_CHECK: ['options'],
  SET_INTEGRATION_SETTINGS: ['options'],
  OPEN_UI: ['content', 'options'],
  EXCLUDE_THIS_SITE: ['content'],
  // A page's content script may ask about one indicator, never for the list.
  GET_ANNOTATION: ['content', 'popup'],
  SAVE_ANNOTATION: ['popup', 'options'],
  GET_NOTE_MARKS: ['popup'],
  GET_NOTE_TAGS: ['popup'],
  DELETE_ANNOTATION: ['popup', 'options'],
  LIST_ANNOTATIONS: ['options'],
  CLEAR_ANNOTATIONS: ['options'],
  IMPORT_ANNOTATIONS: ['options'],
  GET_VULN_STATE: ['popup'],
  SET_VULN_PREFS: ['popup'],
  SEARCH_VULNS: ['popup'],
  GET_VULN: ['popup'],
  GET_VULN_LEVELS: ['popup'],
  // A page may ask about the one CVE that was pressed, never for the inbox or the followed ones.
  GET_VULN_CARD: ['content'],
  OPEN_VULN: ['content'],
  MARK_VULNS_READ: ['popup'],
  SET_VULN_WATCHED: ['popup'],
  TEST_VULN_PUSH: ['popup'],
};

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
    return parsed.pathname === pathSuffix;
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
  // Content script: the sending frame's own URL (always present, and right for
  // an https iframe inside an http page); tab URL only as a fallback.
  if (sender.tab && /^https:\/\//i.test(String(sender.url || sender.tab.url || ''))) {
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
  if (!Object.hasOwn(MESSAGE_CONTEXT_MATRIX, messageType)) return false;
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

/** Tek IOC scan port mesajı (doğrulanmış) — PortProtocolMap SCAN_SINGLE. */
export type SingleScanPortMessage = ScanSingleRequest;

/** Toplu scan port mesajı (doğrulanmış) — PortProtocolMap SCAN_BATCH. */
export type BatchScanPortMessage = ScanBatchRequest;

/** Tek IOC scan port mesajının tip, boyut ve yapı kurallarına uyduğunu doğrular. */
export function isValidSingleScanMessage(msg: unknown): msg is SingleScanPortMessage {
  return safeParseScanSingleRequest(msg).success;
}

/** Toplu scan port mesajının satır sayısı ve satır uzunluğu limitlerine uyduğunu doğrular. */
export function isValidBatchScanMessage(msg: unknown): msg is BatchScanPortMessage {
  return safeParseScanBatchRequest(msg).success;
}

/** Geçerli SCAN_SINGLE mesajını parse eder; geçersizse null. */
export function parseSingleScanMessage(msg: unknown): SingleScanPortMessage | null {
  const parsed = safeParseScanSingleRequest(msg);
  return parsed.success ? parsed.data : null;
}

/** Geçerli SCAN_BATCH mesajını parse eder; geçersizse null. */
export function parseBatchScanMessage(msg: unknown): BatchScanPortMessage | null {
  const parsed = safeParseScanBatchRequest(msg);
  return parsed.success ? parsed.data : null;
}
