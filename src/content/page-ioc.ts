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

/** Background'dan gelen tüm content script ayarlarını uygular. */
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
