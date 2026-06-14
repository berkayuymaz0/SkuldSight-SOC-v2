// Sayfa metninde IoC tespiti — badge oluşturma, risk renklendirme ve kullanıcı ayarlarının uygulanması.

import { setLang, t } from '@/i18n';
import type { ContentSettings } from '@/content/content-settings';
import { isPublicRoutableIp, normalizeCopySummaryFields } from '@/shared/ioc';

import { payloadToBadgeRisk } from '@/content/content-utils';
import {
  BADGE_ATTR_BY_KIND,
  COMBINED_IP_RE,
  DOMAIN_TEXT_RE,
  IPV4_FULL_RE,
  cs,
  type ContentIocKind,
  type ContentScanResult,
} from '@/content/state';

/** Content script arayüzünde i18n çeviri kısayolu. */
export function ct(key: string, vars?: Record<string, string | number>): string {
  return t(key, vars);
}

/** Kullanıcının seçtiği dili belleğe ve sayfa `<html lang>` özniteliğine yansıtır. */
export function syncContentLang(isTr: boolean): void {
  const lang = isTr ? 'tr' : 'en';
  setLang(lang);
  if (document.documentElement) {
    document.documentElement.lang = lang;
  }
}

/** Popup'tan gelen açık/koyu tema tercihini badge ve panele uygular. */
export function applyContentTheme(theme: string): void {
  cs.contentTheme = theme === 'light' ? 'light' : 'dark';
  document
    .querySelectorAll('.vt-domain-badge, .vt-ip-badge, .vt-url-badge, .vt-hash-badge')
    .forEach((btn) => {
      btn.setAttribute('data-vt-theme', cs.contentTheme);
    });
  if (cs.domainPanel) {
    cs.domainPanel.setAttribute('data-vt-theme', cs.contentTheme);
  }
}

/** Kullanıcının satır satır girdiği kara liste kurallarını ayrıştırır (# ile başlayan yorumları atlar). */
export function parseBlacklistRules(raw: unknown): string[] {
  return String(raw ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim().toLowerCase())
    .filter((line) => !!line && line.indexOf('#') !== 0);
}

/** Geçerli sayfa URL'si veya host'u kara listede mi kontrol eder (wildcard ve path kuralları desteklenir). */
export function isCurrentPageBlacklisted(): boolean {
  if (!cs.blacklistRules || cs.blacklistRules.length === 0) {
    return false;
  }
  const href = String(location.href || '').toLowerCase();
  const host = String(location.hostname || '').toLowerCase();
  const path = String(location.pathname || '').toLowerCase();
  for (let i = 0; i < cs.blacklistRules.length; i++) {
    const rule = cs.blacklistRules[i]!;
    if (rule === '*') {
      return true;
    }
    if (rule.indexOf('://') >= 0) {
      if (href.indexOf(rule) === 0) {
        return true;
      }
      continue;
    }
    if (rule[0] === '/') {
      if (path.indexOf(rule) === 0) {
        return true;
      }
      continue;
    }
    if (rule.indexOf('*.') === 0) {
      const suffix = rule.slice(2);
      if (host === suffix || host.endsWith('.' + suffix)) {
        return true;
      }
      continue;
    }
    if (host === rule || host.endsWith('.' + rule)) {
      return true;
    }
  }
  return false;
}

/** Metinde yakalanan hostname'in gerçek bir domain adayı olup olmadığını doğrular (localhost/IP hariç). */
export function isDomainCandidate(hostname: unknown): boolean {
  const host = String(hostname ?? '').trim().toLowerCase();
  if (!host || host.length > 253) {
    return false;
  }
  if (host === 'localhost') {
    return false;
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    return false;
  }
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host);
}

/** Tam eşleşen IPv4 adresi formatını doğrular. */
export function isIPv4(ip: string): boolean {
  return IPV4_FULL_RE.test(ip);
}

/** Tam eşleşen IPv6 adresi formatını doğrular. */
export function isIPv6(ip: string): boolean {
  return /^((?:[A-Fa-f0-9]{1,4}:){7}[A-Fa-f0-9]{1,4}|(?:[A-Fa-f0-9]{1,4}:){1,7}:|(?:[A-Fa-f0-9]{1,4}:){1,6}:[A-Fa-f0-9]{1,4}|(?:[A-Fa-f0-9]{1,4}:){1,5}(?::[A-Fa-f0-9]{1,4}){1,2}|(?:[A-Fa-f0-9]{1,4}:){1,4}(?::[A-Fa-f0-9]{1,4}){1,3}|(?:[A-Fa-f0-9]{1,4}:){1,3}(?::[A-Fa-f0-9]{1,4}){1,4}|(?:[A-Fa-f0-9]{1,4}:){1,2}(?::[A-Fa-f0-9]{1,4}){1,5}|[A-Fa-f0-9]{1,4}:(?:(?::[A-Fa-f0-9]{1,4}){1,6})|:(?:(?::[A-Fa-f0-9]{1,4}){1,7}|:))$/.test(
    ip,
  );
}

/** Özel/yerel ağ IP'lerini eleyerek yalnızca kamuya yönlendirilebilir adresleri kabul eder. */
export function isSupportedPublicIP(ip: string): boolean {
  return isPublicRoutableIp(ip);
}

/** Aynı IoC için tekrar tarama yapılmasını önleyen satır-içi önbellek anahtarı üretir. */
export function inlineCacheKey(kind: string, value: string): string {
  return 'vt:scan:' + String(kind || '') + ':' + String(value || '').toLowerCase();
}

/** Background'dan gelen tüm content script ayarlarını (dil, tema, kara liste, badge açık/kapalı) uygular. */
export function applyContentSettings(data?: ContentSettings | null): void {
  const settings = data ?? {};
  syncContentLang(settings.vtUiLang === 'tr');
  applyContentTheme(settings.vtPopupTheme === 'light' ? 'light' : 'dark');
  cs.blacklistRules.length = 0;
  cs.blacklistRules.push(...parseBlacklistRules(settings.vtDomainBadgeBlacklist));
  cs.contentIocBadgesEnabled = settings.vtContentIocBadges !== false;
  cs.contentCopySummaryFields =
    settings.vtCopySummaryFields && typeof settings.vtCopySummaryFields === 'object'
      ? normalizeCopySummaryFields(settings.vtCopySummaryFields)
      : null;
}

/** IoC türüne göre badge üzerinde gösterilecek küçük SVG simgesini oluşturur. */
function createBadgeIconSvg(kind: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'vt-badge-glyph');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '11');
  svg.setAttribute('height', '11');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (kind === 'url') {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute(
      'd',
      'M6.2 8.75H9.8M8 6.95v3.6M4.5 5.2a5.5 5.5 0 0 1 7 0M4.5 10.8a5.5 5.5 0 0 0 7 0',
    );
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.1');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
  } else if (kind === 'file') {
    const rect = document.createElementNS(ns, 'rect');
    rect.setAttribute('x', '3.25');
    rect.setAttribute('y', '2.75');
    rect.setAttribute('width', '9.5');
    rect.setAttribute('height', '10.5');
    rect.setAttribute('rx', '1.2');
    rect.setAttribute('fill', 'none');
    rect.setAttribute('stroke', 'currentColor');
    rect.setAttribute('stroke-width', '1.1');
    const line1 = document.createElementNS(ns, 'path');
    line1.setAttribute('d', 'M5.5 6.25h5M5.5 8.25h5M5.5 10.25h3.2');
    line1.setAttribute('fill', 'none');
    line1.setAttribute('stroke', 'currentColor');
    line1.setAttribute('stroke-width', '1');
    line1.setAttribute('stroke-linecap', 'round');
    svg.appendChild(rect);
    svg.appendChild(line1);
  } else if (kind === 'domain') {
    const circle = document.createElementNS(ns, 'circle');
    circle.setAttribute('cx', '8');
    circle.setAttribute('cy', '8');
    circle.setAttribute('r', '5.25');
    circle.setAttribute('fill', 'none');
    circle.setAttribute('stroke', 'currentColor');
    circle.setAttribute('stroke-width', '1.15');
    const meridian = document.createElementNS(ns, 'ellipse');
    meridian.setAttribute('cx', '8');
    meridian.setAttribute('cy', '8');
    meridian.setAttribute('rx', '2.15');
    meridian.setAttribute('ry', '5.25');
    meridian.setAttribute('fill', 'none');
    meridian.setAttribute('stroke', 'currentColor');
    meridian.setAttribute('stroke-width', '1');
    const parallel = document.createElementNS(ns, 'path');
    parallel.setAttribute('d', 'M2.75 8h10.5');
    parallel.setAttribute('fill', 'none');
    parallel.setAttribute('stroke', 'currentColor');
    parallel.setAttribute('stroke-width', '1');
    svg.appendChild(circle);
    svg.appendChild(meridian);
    svg.appendChild(parallel);
  } else {
    const paths = [
      'M3 3.25h3.25v3.25H3zM9.75 3.25H13v3.25H9.75zM3 9.5h3.25V12.75H3zM9.75 9.5H13V12.75H9.75z',
      'M5.1 8h1.35M9.55 8h1.35M8 5.1v1.35M8 9.55v1.35',
    ];
    paths.forEach((d, idx) => {
      const el = document.createElementNS(ns, 'path');
      el.setAttribute('d', d);
      if (idx === 0) {
        el.setAttribute('fill', 'currentColor');
        el.setAttribute('stroke', 'none');
      } else {
        el.setAttribute('fill', 'none');
        el.setAttribute('stroke', 'currentColor');
        el.setAttribute('stroke-width', '1.05');
        el.setAttribute('stroke-linecap', 'round');
      }
      svg.appendChild(el);
    });
  }
  return svg;
}

/** VT tarama sonucuna göre tek bir badge'in risk rengini ve (IP için) AbuseIPDB skorunu günceller. */
export function applyBadgeRiskState(
  btn: HTMLButtonElement | null,
  payload: ContentScanResult | null | undefined,
): void {
  if (!btn || !payload || !payload.ok) {
    return;
  }
  const risk = payloadToBadgeRisk(payload);
  btn.setAttribute('data-vt-risk', risk);
  btn.classList.remove('vt-badge-pending');
  if (btn.classList.contains('vt-ip-badge')) {
    let scoreEl = btn.querySelector('.vt-badge-score');
    const abuse = payload.abuseipdb;
    if (abuse && abuse.ok === true && abuse.score != null && isFinite(abuse.score)) {
      if (!scoreEl) {
        scoreEl = document.createElement('span');
        scoreEl.className = 'vt-badge-score';
        btn.appendChild(scoreEl);
      }
      scoreEl.textContent = String(Math.round(abuse.score));
      btn.classList.add('vt-badge-has-score');
    } else {
      scoreEl?.remove();
      btn.classList.remove('vt-badge-has-score');
    }
  }
}

/** Aynı IoC değerine sahip sayfadaki tüm badge'lerin risk durumunu toplu günceller. */
export function applyBadgeRiskStateForAll(
  kind: ContentIocKind,
  value: string,
  payload: ContentScanResult,
): void {
  const attrs = BADGE_ATTR_BY_KIND[kind];
  if (!attrs) {
    return;
  }
  const norm = String(value || '').toLowerCase();
  document.querySelectorAll(`[${attrs.btn}="1"]`).forEach((el) => {
    if (!(el instanceof HTMLButtonElement)) {
      return;
    }
    const v = String(el.getAttribute(attrs.val) || '').toLowerCase();
    if (v === norm) {
      applyBadgeRiskState(el, payload);
    }
  });
}

const BADGE_KIND_META: Record<
  ContentIocKind,
  { cls: string; icon: string; titleKey: string; titleVar: string }
> = {
  domain: {
    cls: 'vt-domain-badge',
    icon: 'domain',
    titleKey: 'domainBadgeButtonTitle',
    titleVar: 'host',
  },
  ip: {
    cls: 'vt-ip-badge',
    icon: 'ip',
    titleKey: 'ipBadgeButtonTitle',
    titleVar: 'ip',
  },
  url: {
    cls: 'vt-url-badge',
    icon: 'url',
    titleKey: 'urlBadgeButtonTitle',
    titleVar: 'url',
  },
  file: {
    cls: 'vt-hash-badge',
    icon: 'file',
    titleKey: 'hashBadgeButtonTitle',
    titleVar: 'hash',
  },
};

/** Tespit edilen IoC için tıklanabilir inline badge düğmesi oluşturur (başlangıçta "bekliyor" durumunda). */
export function createBadge(kind: ContentIocKind, value: string): HTMLButtonElement | null {
  const meta = BADGE_KIND_META[kind];
  const attrs = BADGE_ATTR_BY_KIND[kind];
  if (!meta || !attrs) {
    return null;
  }
  cs.badgeCount += 1;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute(attrs.btn, '1');
  btn.setAttribute(attrs.val, value);
  btn.setAttribute('data-vt-kind', kind);
  const titleVars: Record<string, string> = {};
  titleVars[meta.titleVar] = value;
  btn.title = ct(meta.titleKey, titleVars);
  btn.className = meta.cls + ' vt-badge-pending';
  btn.setAttribute('data-vt-theme', cs.contentTheme);
  btn.appendChild(createBadgeIconSvg(meta.icon));
  return btn;
}

export { DOMAIN_TEXT_RE, COMBINED_IP_RE };
