// Sayfa metninde IoC tespiti — highlight işaretleme, risk durumu ve kullanıcı ayarları.

import { lang, resolveUiLang, setLang, t } from '@/i18n';
import type { ContentSettings } from '@/content/content-settings';
import { resolveCopySummaryConfigFromStorage } from '@/shared/summary/config';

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
} from '@/shared/page-ioc/gate';
import {
  normalizeContentIocChipMode,
  normalizeContentIocDensity,
  normalizeContentIocKinds,
} from '@/shared/page-ioc/prefs';
import { normalizeContentPanelScale } from '@/shared/content-panel-scale';
import { applyPanelScale } from '@/content/panel/scale';

export {
  parsePageListRules,
  serializePageListRules,
  pageMatchesRules,
  normalizeContentIocListMode,
  type ContentIocListMode,
  type PageLocationParts,
} from '@/shared/page-ioc/gate';

export {
  normalizeContentIocKinds,
  normalizeContentIocDensity,
  normalizeContentIocChipMode,
  isContentIocKindEnabled,
  DEFAULT_CONTENT_IOC_KINDS,
  type ContentIocKinds,
  type ContentIocDensity,
  type ContentIocChipMode,
} from '@/shared/page-ioc/prefs';

/** Content script arayüzünde i18n çeviri kısayolu. */
export function ct(key: string, vars?: Record<string, string | number>): string {
  return t(key, vars);
}

export { inlineCacheKey };

export function chipTitleForMark(mark: IocMark): string {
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
  if (mark.kind === 'cve') {
    return t('cveBadgeButtonTitle', { cve: mark.value });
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

/** Kullanıcının seçtiği dili eklenti UI’sine yansıtır (host `<html lang>` dokunulmaz). */
export function syncContentLang(isTr: boolean): void {
  const next = isTr ? 'tr' : 'en';
  const changed = next !== lang();
  setLang(next);
  cs.hoverChip?.setAttribute('lang', next);
  cs.domainPanel?.setAttribute('lang', next);
  refreshVisibleChip();
  if (changed) {
    cs.panelRedraw?.();
  }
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

/** Background'dan gelen tüm content script ayarlarını uygular. */
export function applyContentSettings(data?: ContentSettings | null): void {
  const settings = data ?? {};
  syncContentLang(resolveUiLang(settings.vtUiLang) === 'tr');
  applyContentTheme(settings.vtPopupTheme === 'light' ? 'light' : 'dark');
  cs.contentIocListMode = normalizeContentIocListMode(settings.vtContentIocListMode);
  cs.blacklistRules.length = 0;
  cs.blacklistRules.push(...parsePageListRules(settings.vtDomainBadgeBlacklist));
  cs.whitelistRules.length = 0;
  cs.whitelistRules.push(...parsePageListRules(settings.vtDomainBadgeWhitelist));
  // Fail-closed: missing/undefined stays off (empty GET fallback must not enable badges).
  cs.contentIocBadgesEnabled = settings.vtContentIocBadges === true;
  Object.assign(cs.contentIocKinds, normalizeContentIocKinds(settings.vtContentIocKinds));
  cs.contentIocKinds.cve &&= settings.vtVulnPrefs?.enabled === true;
  cs.contentIocDensity = normalizeContentIocDensity(settings.vtContentIocDensity);
  cs.contentIocChip = normalizeContentIocChipMode(settings.vtContentIocChip);
  cs.contentPanelScale = normalizeContentPanelScale(settings.vtContentPanelScale);
  if (cs.domainPanel) {
    applyPanelScale(cs.domainPanel, cs.contentPanelScale);
  }
  if (document.documentElement) {
    document.documentElement.dataset.vtIocDensity = cs.contentIocDensity;
  }
  cs.contentCopySummaryConfig = resolveCopySummaryConfigFromStorage({
    vtCopySummaryConfig: settings.vtCopySummaryConfig,
    vtCopySummaryFields: settings.vtCopySummaryFields,
  });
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
