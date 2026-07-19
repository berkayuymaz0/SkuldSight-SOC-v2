// VT tehdit paneli — paylaşılan etiket ve istatistik yardımcıları.

import { t } from '@/i18n';

/** UI severity sınıfları (CSS `is-*` / `is-sev-*`). */
export type UiThreatLevel = 'malicious' | 'suspicious' | 'clean' | 'neutral';

const UI_THREAT_LEVELS: readonly UiThreatLevel[] = [
  'malicious',
  'suspicious',
  'clean',
  'neutral',
];

/** Payload / peer seviyesini bilinen UI sınıflarına indirger (`unknown` → neutral). */
export function normalizeUiThreatLevel(level: unknown): UiThreatLevel {
  const s = String(level || '')
    .trim()
    .toLowerCase();
  if (s === 'malicious' || s === 'suspicious' || s === 'clean' || s === 'neutral') {
    return s;
  }
  return 'neutral';
}

/** VT `SEVERITY_*` hero chip → UI sev tonu. */
export function vtSeverityToUiLevel(level: unknown): UiThreatLevel {
  const short = String(level || '')
    .replace(/^SEVERITY_/i, '')
    .trim()
    .toUpperCase();
  if (short === 'HIGH') return 'malicious';
  if (short === 'MEDIUM') return 'suspicious';
  if (short === 'LOW' || short === 'NONE') return 'clean';
  return 'neutral';
}

/** `is-sev-*` sınıflarını tek seviyeye kilitle. */
export function applySevClassList(el: HTMLElement, level: unknown): UiThreatLevel {
  const sev = normalizeUiThreatLevel(level);
  for (const name of UI_THREAT_LEVELS) {
    el.classList.toggle(`is-sev-${name}`, name === sev);
  }
  el.dataset.sev = sev;
  return sev;
}

/** Tehdit seviyesi kodunu kullanıcıya gösterilecek i18n etikete çevirir. */
export function threatLabelFromLevel(level: string): string {
  const sev = normalizeUiThreatLevel(level);
  if (sev === 'malicious') {
    return t('threatMalicious');
  }
  if (sev === 'suspicious') {
    return t('threatSuspicious');
  }
  if (sev === 'clean') {
    return t('threatClean');
  }
  return t('threatNeutral');
}

/** VT last_analysis_stats özetinden zararlı/şüpheli/temiz sayıları toplar. */
export function engineTotals(stats: Record<string, number | undefined> | undefined) {
  const s = stats || {};
  const mal = Number(s.malicious) || 0;
  const susp = Number(s.suspicious) || 0;
  const und = Number(s.undetected) || 0;
  const harmless = Number(s.harmless) || 0;
  const timeout = Number(s.timeout) || 0;
  const failure = Number(s.failure) || 0;
  const confirmedTimeout = Number(s.confirmedTimeout) || 0;
  const typeUnsupported = Number(s.typeUnsupported) || 0;
  const sum = mal + susp + und + harmless + timeout + failure + confirmedTimeout + typeUnsupported;
  return {
    mal,
    susp,
    und,
    other: harmless + timeout + failure + confirmedTimeout + typeUnsupported,
    sum,
    detected: mal + susp,
  };
}

/** VT severity chip kodunu kısa i18n etikete çevirir. */
export function severityChipLabel(level: string): string {
  const short = String(level || '').replace(/^SEVERITY_/, '');
  const key = `vtSeverity_${short}`;
  const msg = t(key);
  return msg !== key ? msg : short;
}
