// Content script tarama istemcisi — badge tıklamasında background'a tek IoC taraması gönderir ve sonucu panelde gösterir.

import { sendToBackground } from '@/content/send-to-background';

import { findFileHashesInText, findUrlsInText, overlapsAny } from '@/content/content-utils';
import {
  applyBadgeRiskStateForAll,
  createBadge,
  ct,
  inlineCacheKey,
  isDomainCandidate,
  isSupportedPublicIP,
} from '@/content/page-ioc';
import {
  attachPanelHandlers,
  ensureDomainPanel,
  inlineScanCacheSet,
  panelDisplayLabel,
  panelHtmlError,
  panelHtmlLoading,
  panelHtmlResult,
  positionPanelNear,
} from '@/content/panel/index';
import {
  BADGE_ATTR_BY_KIND,
  COMBINED_IP_RE,
  DOMAIN_BTN_ATTR,
  DOMAIN_TEXT_RE,
  DOMAIN_TOKEN_ATTR,
  HASH_BTN_ATTR,
  HASH_TOKEN_ATTR,
  IP_BTN_ATTR,
  IP_TOKEN_ATTR,
  URL_BTN_ATTR,
  URL_TOKEN_ATTR,
  cs,
  type ContentIocKind,
  type ContentScanResult,
  type IocRange,
} from '@/content/state';

/** Service worker uykuya geçmiş olabilir; tarama öncesi kuyruk sorgusuyla uyandırır. */
function wakeServiceWorkerThen(callback: () => void): void {
  void sendToBackground('GET_QUEUE').finally(() => {
    callback();
  });
}

/** Inline IoC badge'ine tıklandığında önbellekten panel gösterir veya yeni tarama başlatır. */
export function onBadgeClick(ev: Event): void {
  ev.preventDefault();
  ev.stopPropagation();
  const btn = ev.currentTarget;
  if (!(btn instanceof HTMLButtonElement)) {
    return;
  }
  const kind = btn.getAttribute('data-vt-kind') as ContentIocKind | null;
  const attrs = kind ? BADGE_ATTR_BY_KIND[kind] : undefined;
  if (!attrs) {
    return;
  }
  const value = btn.getAttribute(attrs.val);
  if (!value) {
    return;
  }
  showCachedOrScanPanel(kind!, value, btn);
}

/** Önbellekte sonuç varsa anında panel açar; yoksa background taramasını tetikler. */
function showCachedOrScanPanel(
  iocKind: ContentIocKind,
  value: string,
  anchorBtn: HTMLButtonElement,
): void {
  const cacheKey = inlineCacheKey(iocKind, value);
  const cached = cs.inlineScanCache.get(cacheKey);
  if (cached?.ok) {
    cs.panelLastScanResult = cached;
    const panel = ensureDomainPanel();
    const label = panelDisplayLabel(iocKind, value);
    panel.innerHTML = panelHtmlResult(label, cached, iocKind);
    attachPanelHandlers(value);
    positionPanelNear(anchorBtn);
    applyBadgeRiskStateForAll(iocKind, value, cached);
    return;
  }
  runInlineScan(iocKind, value, anchorBtn);
}

/** Background'a tek IoC taraması gönderir; port üzerinden sonucu dinler ve paneli günceller. */
function runInlineScan(
  iocKind: ContentIocKind,
  value: string,
  anchorBtn: HTMLButtonElement,
): void {
  const panel = ensureDomainPanel();
  const label = panelDisplayLabel(iocKind, value);
  cs.panelLastScanResult = null;
  panel.innerHTML = panelHtmlLoading(label);
  attachPanelHandlers(value);
  positionPanelNear(anchorBtn);
  wakeServiceWorkerThen(() => {
    const cport = chrome.runtime.connect({ name: 'vt-single' });
    let handled = false;
    let timeoutTimer: number | null = null;
    function finishWithError(message: string): void {
      if (handled) {
        return;
      }
      handled = true;
      if (timeoutTimer !== null) {
        window.clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      cs.panelLastScanResult = null;
      panel.innerHTML = panelHtmlError(label, message || ct('domainBadgeScanFailed'));
      attachPanelHandlers(value);
      positionPanelNear(anchorBtn);
      try {
        cport.disconnect();
      } catch {
        // Port may already be gone.
      }
    }

    cport.onMessage.addListener((msg: { type?: string; result?: ContentScanResult }) => {
      if (!msg || msg.type !== 'SCAN_RESULT' || handled) {
        return;
      }
      handled = true;
      if (timeoutTimer !== null) {
        window.clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      const res = msg.result;
      if (!res?.ok) {
        cs.panelLastScanResult = null;
        panel.innerHTML = panelHtmlError(label, res || { errorKey: 'errorScanFailed' });
      } else {
        cs.panelLastScanResult = res;
        inlineScanCacheSet(inlineCacheKey(iocKind, value), res);
        applyBadgeRiskStateForAll(iocKind, value, res);
        panel.innerHTML = panelHtmlResult(label, res, iocKind);
      }
      attachPanelHandlers(value);
      positionPanelNear(anchorBtn);
      try {
        cport.disconnect();
      } catch {
        // Port may already be gone.
      }
    });

    cport.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      finishWithError(ct('domainBadgeScanFailed'));
    });

    timeoutTimer = window.setTimeout(() => {
      finishWithError(ct('domainBadgeScanFailed'));
    }, 45000);

    cport.postMessage({
      type: 'SCAN_SINGLE',
      payload: value,
      stripNoise: false,
      source: 'content',
    });
  });
}

/** Metin düğümünün IoC taramasından hariç tutulup tutulmayacağını belirler (script, input, mevcut badge vb.). */
export function shouldSkipTextNode(node: Text | null): boolean {
  if (!node || !node.parentElement) {
    return true;
  }
  if (!node.nodeValue || node.nodeValue.trim().length < 4) {
    return true;
  }
  const p = node.parentElement;
  if (
    p.closest(
      'script,style,noscript,textarea,input,select,option,button,code,pre,[contenteditable="true"]',
    )
  ) {
    return true;
  }
  if (p.closest(`[${DOMAIN_TOKEN_ATTR}="1"]`)) {
    return true;
  }
  if (p.closest(`[${IP_TOKEN_ATTR}="1"]`)) {
    return true;
  }
  if (p.closest(`[${URL_TOKEN_ATTR}="1"]`)) {
    return true;
  }
  if (p.closest(`[${HASH_TOKEN_ATTR}="1"]`)) {
    return true;
  }
  if (p.closest(`[${DOMAIN_BTN_ATTR}="1"]`)) {
    return true;
  }
  if (p.closest(`[${IP_BTN_ATTR}="1"]`)) {
    return true;
  }
  if (p.closest(`[${URL_BTN_ATTR}="1"]`)) {
    return true;
  }
  if (p.closest(`[${HASH_BTN_ATTR}="1"]`)) {
    return true;
  }
  return false;
}

/** Metin parçasındaki URL, IP, domain ve dosya hash aralıklarını çakışmasız biçimde toplar. */
export function collectIocRanges(original: string): IocRange[] {
  const occupied: Array<{ start: number; end: number }> = [];
  const ranges: IocRange[] = [];
  function addRange(r: IocRange): void {
    if (overlapsAny(r, occupied)) {
      return;
    }
    occupied.push(r);
    ranges.push(r);
  }

  findUrlsInText(original).forEach((u) => {
    addRange({ start: u.start, end: u.end, value: u.value, kind: 'url' });
  });

  COMBINED_IP_RE.lastIndex = 0;
  let m: RegExpExecArray | null = null;
  while ((m = COMBINED_IP_RE.exec(original))) {
    const ip = m[0];
    if (!isSupportedPublicIP(ip)) {
      continue;
    }
    addRange({ start: m.index, end: m.index + ip.length, value: ip, kind: 'ip' });
  }

  DOMAIN_TEXT_RE.lastIndex = 0;
  while ((m = DOMAIN_TEXT_RE.exec(original))) {
    const full = m[0];
    const start = m.index;
    const end = start + full.length;
    const beforeCh = start > 0 ? original[start - 1] : '';
    if (beforeCh === '@') {
      continue;
    }
    const domain = full.toLowerCase();
    if (!isDomainCandidate(domain)) {
      continue;
    }
    addRange({ start, end, value: domain, kind: 'domain', display: full });
  }

  findFileHashesInText(original).forEach((h) => {
    addRange({ start: h.start, end: h.end, value: h.value, kind: 'file' });
  });

  ranges.sort((a, b) => a.start - b.start);
  return ranges;
}

/** IoC aralığı için tıklanabilir badge oluşturur ve tıklama olayını bağlar. */
export function createBadgeForRange(r: IocRange): HTMLButtonElement | null {
  const btn = createBadge(r.kind, r.value);
  if (btn) {
    btn.addEventListener('click', onBadgeClick, true);
  }
  return btn;
}
