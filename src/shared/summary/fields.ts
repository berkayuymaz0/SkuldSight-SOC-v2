// Özet metni için tipler, alan sıralaması ve imza/itibar formatlama.

export type SignatureState = 'valid' | 'invalid' | 'unknown';

export type TranslateFn = (
  key: string,
  vars?: Record<string, string | number>,
) => string;

export interface ApplyI18nOptions {
  titleKey?: string;
  titleSuffixKey?: string;
  titleJoiner?: string;
}

export interface SignatureInfo {
  verified?: boolean | string | null;
  signers?: unknown[] | string | null;
}

export interface SummaryDetailRow {
  id: string;
  value?: unknown;
}

export interface SummaryPayload {
  ok?: boolean;
  ioc?: string;
  iocKind?: string;
  reputation?: unknown;
  permalink?: string;
  threatLevel?: string;
  stats?: {
    malicious?: number;
    suspicious?: number;
    undetected?: number;
  };
  threatContext?: {
    suggestedLabel?: string;
    popularNames?: Array<{ value?: string }>;
    distinctLabels?: Array<{ label?: string; count?: number }>;
  };
  details?: SummaryDetailRow[];
  hero?: {
    tagChips?: Array<{ value?: string }>;
  };
  mitreTechniques?: {
    ids?: string[];
  };
}

const SUMMARY_KIND_I18N: Record<string, string> = {
  ip: 'optKindIp',
  domain: 'optKindDomain',
  url: 'optKindUrl',
  file: 'optKindFile',
};

// IoC türüne göre özet satırındaki detay alanlarının gösterim sırası (arka plan extractIocDetails ile uyumlu).
export const SUMMARY_DETAIL_ORDER: Record<string, string[]> = {
  file: [
    'detailFileName',
    'detailFileSize',
    'detailFileType',
    'detailProduct',
    'detailDescription',
    'detailSigners',
    'detailCopyright',
    'detailSignatureStatus',
    'detailMd5',
    'detailSha1',
    'detailSha256',
    'detailMagic',
    'detailTimesSubmitted',
    'detailContactedWithDetections',
    'detailFirstSeen',
    'detailLastSeen',
    'detailLastAnalysis',
  ],
  domain: [
    'detailRegistrar',
    'detailWhois',
    'detailCategories',
    'detailCreationDate',
    'detailLastAnalysis',
    'detailDnsValues',
    'detailVotes',
    'detailHttpsCert',
  ],
  ip: [
    'detailCountry',
    'detailRir',
    'detailAsn',
    'detailAsOwner',
    'detailNetwork',
    'detailLastAnalysis',
    'detailVotes',
    'detailJarm',
    'detailHttpsCert',
    'detailAbuseScore',
    'detailAbuseReports',
    'detailAbuseLastReported',
    'detailAbuseTopCategory',
  ],
  url: [
    'detailFinalUrl',
    'detailPageTitle',
    'detailHttpStatus',
    'detailRedirectChain',
    'detailLastAnalysis',
    'detailCategories',
  ],
};

export const SUMMARY_DETAIL_FIELD_KEY: Record<string, string> = {
  detailAbuseScore: 'abuseScore',
  detailAbuseReports: 'abuseReports',
};

// VirusTotal itibar skorunu özet satırında gösterilecek metne dönüştürür.
export function formatReputationSummary(rep: unknown): string {
  if (rep === undefined || rep === null || rep === '') {
    return '—';
  }
  return String(rep);
}

// Dosya imza doğrulama durumunu VT signature_info yanıtından geçerli/geçersiz/bilinmiyor olarak çıkarır.
export function resolveSignatureState(signatureInfo: unknown): SignatureState {
  const sig =
    signatureInfo && typeof signatureInfo === 'object'
      ? (signatureInfo as SignatureInfo)
      : {};
  const raw = sig.verified;
  if (raw === undefined || raw === null || raw === '') {
    const signers = sig.signers;
    const hasSigners = Array.isArray(signers)
      ? signers.some((x) => x)
      : !!String(signers ?? '').trim();
    return hasSigners ? 'valid' : 'unknown';
  }
  if (typeof raw === 'boolean') {
    return raw ? 'valid' : 'invalid';
  }
  const s = String(raw).trim().toLowerCase();
  if (/^(valid|signed|true|yes|ok|verified)$/.test(s)) {
    return 'valid';
  }
  if (/^(invalid|unsigned|false|no|expired|revoked|not\s*signed|unverified|a\s*problem)/.test(s)) {
    return 'invalid';
  }
  return 'unknown';
}

// İmza durumu için çeviri anahtarını seçer.
export function signatureStatusI18nKey(state: SignatureState): string {
  if (state === 'valid') {
    return 'detailSignatureValid';
  }
  if (state === 'invalid') {
    return 'detailSignatureInvalid';
  }
  return 'detailSignatureUnknown';
}

// Özet veya detay satırında imza durumunu kullanıcıya lokalize metin olarak sunar.
export function formatSignatureDetailValue(
  signatureInfo: unknown,
  translate?: TranslateFn,
): string {
  const t: TranslateFn =
    typeof translate === 'function' ? translate : (k) => k;
  const state = resolveSignatureState(signatureInfo);
  const key = signatureStatusI18nKey(state);
  const label = t(key);
  const sig =
    signatureInfo && typeof signatureInfo === 'object'
      ? (signatureInfo as SignatureInfo)
      : null;
  const raw =
    sig &&
    sig.verified !== undefined &&
    sig.verified !== null &&
    sig.verified !== ''
      ? String(sig.verified).trim()
      : '';
  if (raw && label !== raw && state !== 'unknown') {
    return label + ' (' + raw + ')';
  }
  return label !== key ? label : raw || t('detailSignatureUnknown');
}

export function localizedIocKind(kind: string, translate: TranslateFn): string {
  const key = SUMMARY_KIND_I18N[kind];
  return key ? translate(key) : kind || '';
}

export function formatDetailRowValue(row: SummaryDetailRow, translate: TranslateFn): string {
  let val = row.value;
  if (row.id === 'detailSignatureStatus') {
    if (val === 'valid' || val === 'invalid' || val === 'unknown') {
      val = translate(signatureStatusI18nKey(val));
    }
  }
  return String(val != null ? val : '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normSummaryToken(s: unknown): string {
  return String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function summaryValueSeen(seen: Set<string>, value: unknown): boolean {
  const n = normSummaryToken(value);
  if (!n) {
    return true;
  }
  if (seen.has(n)) {
    return true;
  }
  seen.add(n);
  return false;
}

export function pushSummaryLine(
  lines: string[],
  seen: Set<string>,
  text: string,
  value: unknown,
): void {
  const v = String(value != null ? value : '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!v) {
    return;
  }
  if (summaryValueSeen(seen, v)) {
    return;
  }
  lines.push(text);
}
