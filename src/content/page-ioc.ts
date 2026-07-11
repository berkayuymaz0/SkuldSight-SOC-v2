// Sayfa metninde IoC tespiti — highlight işaretleme, risk durumu ve kullanıcı ayarları.

import { setLang, t } from '@/i18n';
import type { ContentSettings } from '@/content/content-settings';
import { normalizeCopySummaryFields } from '@/shared/ioc';

import { payloadToBadgeRisk, inlineCacheKey } from '@/content/content-utils';
import {
  cs,
  type ContentIocKind,
  type ContentScanResult,
  type IocMark,
} from '@/content/state';
import { moveMarksForValue, type IocMarkState } from '@/content/highlight/marks';
import {
  normalizeContentIocListMode,
  parsePageListRules,
  shouldBlockOnPageIoc as shouldBlockOnPageIocPure,
} from '@/content/page-ioc-gate';
import {
  normalizeContentIocChipMode,
  normalizeContentIocDensity,
  normalizeContentIocKinds,
} from '@/content/page-ioc-prefs';

export {
  parsePageListRules,
  serializePageListRules,
  pageMatchesRules,
  shouldBlockOnPageIoc as shouldBlockOnPageIocForLocation,
  normalizeContentIocListMode,
  type ContentIocListMode,
  type PageLocationParts,
} from '@/content/page-ioc-gate';

export {
  normalizeContentIocKinds,
  normalizeContentIocDensity,
  normalizeContentIocChipMode,
  isContentIocKindEnabled,
  DEFAULT_CONTENT_IOC_KINDS,
  type ContentIocKinds,
  type ContentIocDensity,
  type ContentIocChipMode,
} from '@/content/page-ioc-prefs';

/** @deprecated Prefer parsePageListRules. */
export const parseBlacklistRules = parsePageListRules;

/** Content script arayüzünde i18n çeviri kısayolu. */
export function ct(key: string, vars?: Record<string, string | number>): string {
  return t(key, vars);
}

export { inlineCacheKey };

function chipTitleForMark(mark: IocMark): string {
  const vars: Record<string, string> = {};
  if (mark.kind === 'domain') {
    vars.host = mark.value;
    return t('domainBadgeButtonTitle', vars);
  }
  if (mark.kind === 'ip') {
    vars.ip = mark.value;
    return t('ipBadgeButtonTitle', vars);
  }
  if (mark.kind === 'url') {
    vars.url = mark.value;
    return t('urlBadgeButtonTitle', vars);
  }
  vars.hash = mark.value;
  return t('hashBadgeButtonTitle', vars);
}

/** Refresh visible chip labels/theme without importing hover-chip (avoids cycles). */
function refreshVisibleChip(): void {
  const mark = cs.hoverChipMark;
  const chip = cs.hoverChip;
  if (!mark || !chip || chip.hidden) {
    return;
  }
  chip.setAttribute('data-vt-theme', cs.contentTheme);
  chip.setAttribute('data-vt-state', mark.state);
  const title = chipTitleForMark(mark);
  chip.title = title;
  chip.setAttribute('aria-label', title);
}

/** Kullanıcının seçtiği dili belleğe ve sayfa `<html lang>` özniteliğine yansıtır. */
export function syncContentLang(isTr: boolean): void {
  const lang = isTr ? 'tr' : 'en';
  setLang(lang);
  if (document.documentElement) {
    document.documentElement.lang = lang;
  }
  refreshVisibleChip();
}

/** Popup'tan gelen açık/koyu tema tercihini chip ve panele uygular. */
export function applyContentTheme(theme: string): void {
  cs.contentTheme = theme === 'light' ? 'light' : 'dark';
  if (cs.hoverChip) {
    cs.hoverChip.setAttribute('data-vt-theme', cs.contentTheme);
  }
  if (cs.domainPanel) {
    cs.domainPanel.setAttribute('data-vt-theme', cs.contentTheme);
  }
  refreshVisibleChip();
}

/** True when on-page IoC must be blocked for the current document URL. */
export function shouldBlockOnPageIoc(): boolean {
  return shouldBlockOnPageIocPure({
    mode: cs.contentIocListMode,
    blacklistRules: cs.blacklistRules,
    whitelistRules: cs.whitelistRules,
    location: {
      href: String(location.href || ''),
      host: String(location.hostname || ''),
      path: String(location.pathname || ''),
    },
  });
}

/** @deprecated Use shouldBlockOnPageIoc. */
export function isCurrentPageBlacklisted(): boolean {
  return shouldBlockOnPageIoc();
}

/** Background'dan gelen tüm content script ayarlarını uygular. */
export function applyContentSettings(data?: ContentSettings | null): void {
  const settings = data ?? {};
  syncContentLang(settings.vtUiLang === 'tr');
  applyContentTheme(settings.vtPopupTheme === 'light' ? 'light' : 'dark');
  cs.contentIocListMode = normalizeContentIocListMode(settings.vtContentIocListMode);
  cs.blacklistRules.length = 0;
  cs.blacklistRules.push(...parsePageListRules(settings.vtDomainBadgeBlacklist));
  cs.whitelistRules.length = 0;
  cs.whitelistRules.push(...parsePageListRules(settings.vtDomainBadgeWhitelist));
  cs.contentIocBadgesEnabled = settings.vtContentIocBadges !== false;
  Object.assign(cs.contentIocKinds, normalizeContentIocKinds(settings.vtContentIocKinds));
  cs.contentIocDensity = normalizeContentIocDensity(settings.vtContentIocDensity);
  cs.contentIocChip = normalizeContentIocChipMode(settings.vtContentIocChip);
  if (document.documentElement) {
    document.documentElement.dataset.vtIocDensity = cs.contentIocDensity;
  }
  cs.contentCopySummaryFields =
    settings.vtCopySummaryFields && typeof settings.vtCopySummaryFields === 'object'
      ? normalizeCopySummaryFields(settings.vtCopySummaryFields)
      : null;
}

function riskToMarkState(risk: string): IocMarkState {
  if (risk === 'malicious' || risk === 'suspicious' || risk === 'clean') {
    return risk;
  }
  return 'unknown';
}

/** Tarama sonucuna göre aynı değerdeki tüm highlight mark'larını verdict rengine taşır. */
export function applyMarkRiskStateForAll(
  kind: ContentIocKind,
  value: string,
  payload: ContentScanResult,
): void {
  const risk = payloadToBadgeRisk(payload);
  moveMarksForValue(kind, value, riskToMarkState(risk));
}
