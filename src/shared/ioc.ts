// IoC sınıflandırma, VT etiket tonları ve tarama sonucu rozet mantığı için birleşik paylaşımlı modül.

import { detectIoc, isIpv6, isPublicRoutableIp } from '@/core/ioc/detect';

export {
  COPY_SUMMARY_DOM_ID_SUFFIX,
  copySummaryFieldKeys,
  copySummaryInputId,
  defaultCopySummaryFields,
  normalizeCopySummaryFields,
} from './copy-summary';
export type {
  CopySummaryFieldKey,
  CopySummaryFields,
  CopySummaryKind,
} from './copy-summary';

export {
  findFileHashesInText,
  findUrlsInText,
  isFileHashToken,
  isLikelyHttpUrl,
  normalizeUrlCandidate,
  overlapsAny,
  prepareUrlForExternalScan,
  rangesOverlap,
  shortenHash,
} from './text-ranges';
export type { FileHashToken, TextRange } from './text-ranges';

export { isIpv6, isPublicRoutableIp };

export type VtTagTone = 'threat' | 'good' | 'warn' | 'file' | 'neutral';

export interface HeroChip {
  type: 'tag';
  value: string;
  tone: VtTagTone;
}

export type IocKind = 'ip' | 'domain' | 'url' | 'file' | 'unknown';
export type AbuseRiskTier = 'unknown' | 'low' | 'medium' | 'high' | 'critical';
export type BadgeRisk = 'unknown' | 'malicious' | 'suspicious' | 'clean';
export type RelMode = 'none' | 'primary' | 'full';

type TranslateFn = (key: string) => string;

/** IoC türü kodunu yerelleştirilmiş etikete çevirir (options / analytics). */
export function iocKindLabel(kind: string, translate: TranslateFn): string {
  if (kind === 'ip') return translate('optKindIp');
  if (kind === 'domain') return translate('optKindDomain');
  if (kind === 'url') return translate('optKindUrl');
  if (kind === 'file') return translate('optKindFile');
  return kind || '—';
}

// VirusTotal etiket metninden özet kartındaki renk tonunu (tehdit, temiz, şüpheli vb.) belirler.
export function classifyVtTagTone(tag: unknown): VtTagTone {
  const s = String(tag ?? '').toLowerCase();
  if (
    /malware|trojan|ransom|phish|exploit|backdoor|dropper|stealer|virus|worm|rat|miner|keylog|rootkit|apt|packed|obfus|shellcode|cve-|cve_/.test(
      s,
    )
  ) {
    return 'threat';
  }
  if (/legitimate|signed|trusted|clean|safe|whitelisted|known|benign|valid/.test(s)) {
    return 'good';
  }
  if (/suspicious|risk|untrusted|unsigned|invalid|pua|adware|grayware|greyware|spam/.test(s)) {
    return 'warn';
  }
  if (
    /peexe|elf|macho|pdf|docx|android|ios|assembly|installer|package|xar|script|powershell|macro/.test(
      s,
    )
  ) {
    return 'file';
  }
  return 'neutral';
}

// VT etiket listesini özet kartındaki renkli chip'lere dönüştürür.
export function mapTagsToHeroChips(tags: unknown, max?: number): HeroChip[] {
  if (!Array.isArray(tags)) {
    return [];
  }
  const lim = Number(max) > 0 ? Number(max) : 12;
  const out: HeroChip[] = [];
  for (let i = 0; i < tags.length && out.length < lim; i++) {
    const val = String(tags[i] ?? '').replace(/\s+/g, ' ').trim();
    if (!val) {
      continue;
    }
    out.push({
      type: 'tag',
      value: val.slice(0, 80),
      tone: classifyVtTagTone(val),
    });
  }
  return out;
}

// Girilen metnin ip, domain, url veya file IoC türünü tespit eder.
export function detectIocKind(raw: unknown): IocKind {
  return detectIoc(raw).kind;
}

// AbuseIPDB skorunu düşük, orta, yüksek veya kritik risk katmanına eşler.
export function abuseScoreToRiskTier(score: unknown): AbuseRiskTier {
  if (typeof score !== 'number' || !isFinite(score)) {
    return 'unknown';
  }
  if (score <= 24) {
    return 'low';
  }
  if (score <= 49) {
    return 'medium';
  }
  if (score <= 74) {
    return 'high';
  }
  return 'critical';
}

// Tarama sonucundan durum rozetini (zararlı, şüpheli, temiz, bilinmeyen) üretir.
export function payloadToBadgeRisk(payload: unknown): BadgeRisk {
  const p = payload as { ok?: boolean; threatLevel?: string } | null | undefined;
  if (!p || !p.ok) {
    return 'unknown';
  }
  const level = p.threatLevel || 'clean';
  if (level === 'malicious') {
    return 'malicious';
  }
  if (level === 'suspicious') {
    return 'suspicious';
  }
  if (level === 'unknown') {
    return 'unknown';
  }
  return 'clean';
}

// Popup'taki ilişkili nesne checkbox'larını relMode değerine çevirir.
export function relModeFromCheckboxes(relOn: unknown, relSecondaryOn: unknown): RelMode {
  if (!relOn) {
    return 'none';
  }
  return relSecondaryOn ? 'full' : 'primary';
}

// relMode değerini popup ayar checkbox durumuna geri dönüştürür.
export function checkboxesFromRelMode(relMode: unknown): {
  rel: boolean;
  relSecondary: boolean;
} {
  if (relMode === 'full') {
    return { rel: true, relSecondary: true };
  }
  if (relMode === 'primary') {
    return { rel: true, relSecondary: false };
  }
  return { rel: false, relSecondary: false };
}
