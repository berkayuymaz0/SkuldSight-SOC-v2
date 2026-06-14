// VT tehdit paneli — paylaşılan etiket ve istatistik yardımcıları.

import { t } from '@/i18n';

/** Tehdit seviyesi kodunu kullanıcıya gösterilecek i18n etikete çevirir. */
export function threatLabelFromLevel(level: string): string {
  if (level === 'malicious') {
    return t('threatMalicious');
  }
  if (level === 'suspicious') {
    return t('threatSuspicious');
  }
  return t('threatClean');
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
