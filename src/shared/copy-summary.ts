// "Özeti kopyala" özelliğinde hangi alanların IoC türüne göre dahil edileceğini yönetir.

export type CopySummaryKind = 'ip' | 'domain' | 'url' | 'file';
export type CopySummaryFieldKey =
  | 'ioc'
  | 'kind'
  | 'threatLevel'
  | 'vt'
  | 'detectionRatio'
  | 'reputation'
  | 'suggestedThreat'
  | 'abuseScore'
  | 'abuseReports'
  | 'tags'
  | 'distinctLabels'
  | 'mitre'
  | 'time'
  | 'reportLink';

export type CopySummaryFields = Record<
  CopySummaryKind,
  Record<CopySummaryFieldKey, boolean>
>;

const COPY_SUMMARY_KINDS: CopySummaryKind[] = ['ip', 'domain', 'url', 'file'];
const COPY_SUMMARY_FIELD_KEYS: CopySummaryFieldKey[] = [
  'ioc',
  'kind',
  'threatLevel',
  'vt',
  'detectionRatio',
  'reputation',
  'suggestedThreat',
  'abuseScore',
  'abuseReports',
  'tags',
  'distinctLabels',
  'mitre',
  'time',
  'reportLink',
];

export const DEFAULT_COPY_SUMMARY_FIELDS: CopySummaryFields = {
  ip: {
    ioc: true,
    kind: true,
    threatLevel: true,
    vt: true,
    detectionRatio: true,
    reputation: true,
    suggestedThreat: true,
    abuseScore: true,
    abuseReports: true,
    tags: true,
    distinctLabels: false,
    mitre: false,
    time: true,
    reportLink: true,
  },
  domain: {
    ioc: true,
    kind: true,
    threatLevel: true,
    vt: true,
    detectionRatio: true,
    reputation: true,
    suggestedThreat: true,
    abuseScore: false,
    abuseReports: false,
    tags: true,
    distinctLabels: true,
    mitre: false,
    time: true,
    reportLink: true,
  },
  url: {
    ioc: true,
    kind: true,
    threatLevel: true,
    vt: true,
    detectionRatio: true,
    reputation: true,
    suggestedThreat: true,
    abuseScore: false,
    abuseReports: false,
    tags: true,
    distinctLabels: true,
    mitre: false,
    time: true,
    reportLink: true,
  },
  file: {
    ioc: true,
    kind: true,
    threatLevel: true,
    vt: true,
    detectionRatio: true,
    reputation: true,
    suggestedThreat: true,
    abuseScore: false,
    abuseReports: false,
    tags: true,
    distinctLabels: true,
    mitre: true,
    time: true,
    reportLink: true,
  },
};

/** Options kopyalama matrisi toggle id'si için alan adı → DOM suffix eşlemesi. */
export const COPY_SUMMARY_DOM_ID_SUFFIX: Record<string, string> = {
  threatLevel: 'threat',
  detectionRatio: 'ratio',
  reputation: 'rep',
  suggestedThreat: 'suggested',
  abuseScore: 'abuse-score',
  abuseReports: 'abuse-reports',
  distinctLabels: 'labels',
  reportLink: 'report',
};

/** Kopya matrisi toggle düğmesinin DOM id'sini IoC türü ve alan adından üretir. */
export function copySummaryInputId(kind: CopySummaryKind, field: string): string {
  return `copy-${kind}-${COPY_SUMMARY_DOM_ID_SUFFIX[field] ?? field}`;
}

// Her IoC türü için varsayılan kopyalama alanı tercihlerini döndürür.
export function defaultCopySummaryFields(): CopySummaryFields {
  const out = {} as CopySummaryFields;
  COPY_SUMMARY_KINDS.forEach((kind) => {
    out[kind] = { ...DEFAULT_COPY_SUMMARY_FIELDS[kind] };
  });
  return out;
}

// Ayarlar UI'sında gösterilecek kopyalanabilir alan anahtar listesini sağlar.
export function copySummaryFieldKeys(): CopySummaryFieldKey[] {
  return COPY_SUMMARY_FIELD_KEYS.slice();
}

// Storage'daki kısmi veya bozuk alan seçimlerini güvenli tam yapıya getirir.
export function normalizeCopySummaryFields(raw: unknown): CopySummaryFields {
  const src =
    raw && typeof raw === 'object' ? (raw as Partial<CopySummaryFields>) : {};
  const fallback = defaultCopySummaryFields();
  const out = {} as CopySummaryFields;
  COPY_SUMMARY_KINDS.forEach((kind) => {
    const rowRaw = src[kind];
    const row: Partial<Record<CopySummaryFieldKey, boolean>> =
      rowRaw && typeof rowRaw === 'object' ? rowRaw : {};
    out[kind] = {} as Record<CopySummaryFieldKey, boolean>;
    COPY_SUMMARY_FIELD_KEYS.forEach((field) => {
      const val = row[field];
      if (val === true || val === false) {
        out[kind][field] = val;
      } else {
        out[kind][field] = fallback[kind][field] === true;
      }
    });
  });
  return out;
}
