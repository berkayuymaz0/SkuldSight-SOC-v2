// Extension kullanım istatistikleri: tarama sayısı, tehdit dağılımı ve günlük grafik verisi normalizasyonu.

export const DEFAULT_ANALYTICS_VERSION = 2;
export const DEFAULT_ANALYTICS_DAYS_KEEP = 60;

export interface AbuseAnalytics {
  lookups: number;
  high: number;
  elevated: number;
}

export interface ThreatCounts {
  malicious: number;
  suspicious: number;
  clean: number;
  unknown: number;
}

export interface KindCounts {
  ip: number;
  domain: number;
  url: number;
  file: number;
}

export interface Analytics {
  version: number;
  totalScans: number;
  threats: ThreatCounts;
  byKind: KindCounts;
  abuse: AbuseAnalytics;
  byDay: Record<string, number>;
  lastUpdated: number;
}

export interface NormalizeAnalyticsOptions {
  version?: number;
  daysKeep?: number;
  pruneByDay?: boolean;
}

// AbuseIPDB sorgu sayaçları için sıfır şablon döndürür.
export function defaultAbuseAnalytics(): AbuseAnalytics {
  return { lookups: 0, high: 0, elevated: 0 };
}

// Yeni kullanıcı veya bozuk veri durumunda boş analitik kaydı oluşturur.
export function defaultAnalytics(version?: number): Analytics {
  return {
    version: Number(version) || DEFAULT_ANALYTICS_VERSION,
    totalScans: 0,
    threats: { malicious: 0, suspicious: 0, clean: 0, unknown: 0 },
    byKind: { ip: 0, domain: 0, url: 0, file: 0 },
    abuse: defaultAbuseAnalytics(),
    byDay: {},
    lastUpdated: 0,
  };
}

// Eski günlük kayıtları saklama süresinin dışında bırakarak storage şişmesini önler.
export function pruneByDay(
  byDay: Record<string, number> | null | undefined,
  daysKeep?: number,
): Record<string, number> {
  const keep = Math.max(1, Number(daysKeep) || DEFAULT_ANALYTICS_DAYS_KEEP);
  const cutoff = Date.now() - keep * 24 * 60 * 60 * 1000;
  const out: Record<string, number> = {};
  Object.keys(byDay ?? {}).forEach((k) => {
    const parts = k.split('-');
    if (parts.length !== 3) {
      return;
    }
    const t = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])).getTime();
    if (isFinite(t) && t >= cutoff) {
      out[k] = Math.max(0, Number(byDay![k]) || 0);
    }
  });
  return out;
}

// chrome.storage analytics objesini güvenli sayılarla şemaya oturtur.
export function normalizeAnalytics(
  raw: unknown,
  opts?: NormalizeAnalyticsOptions,
): Analytics {
  const options = opts ?? {};
  const version = Number(options.version) || DEFAULT_ANALYTICS_VERSION;
  const daysKeep = Number(options.daysKeep) || DEFAULT_ANALYTICS_DAYS_KEEP;
  const shouldPrune = options.pruneByDay !== false;
  const base = defaultAnalytics(version);
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const threats =
    src.threats && typeof src.threats === 'object'
      ? (src.threats as Record<string, unknown>)
      : {};
  const byKind =
    src.byKind && typeof src.byKind === 'object'
      ? (src.byKind as Record<string, unknown>)
      : {};
  const abuseSrc =
    src.abuse && typeof src.abuse === 'object'
      ? (src.abuse as Record<string, unknown>)
      : {};
  const byDay =
    src.byDay && typeof src.byDay === 'object'
      ? (src.byDay as Record<string, number>)
      : {};
  return {
    version,
    totalScans: Math.max(0, Number(src.totalScans) || 0),
    threats: {
      malicious: Math.max(0, Number(threats.malicious) || 0),
      suspicious: Math.max(0, Number(threats.suspicious) || 0),
      clean: Math.max(0, Number(threats.clean) || 0),
      unknown: Math.max(0, Number(threats.unknown) || 0),
    },
    byKind: {
      ip: Math.max(0, Number(byKind.ip) || 0),
      domain: Math.max(0, Number(byKind.domain) || 0),
      url: Math.max(0, Number(byKind.url) || 0),
      file: Math.max(0, Number(byKind.file) || 0),
    },
    abuse: {
      lookups: Math.max(0, Number(abuseSrc.lookups) || 0),
      high: Math.max(0, Number(abuseSrc.high) || 0),
      elevated: Math.max(0, Number(abuseSrc.elevated) || 0),
    },
    byDay: shouldPrune ? pruneByDay(byDay, daysKeep) : byDay,
    lastUpdated: Number(src.lastUpdated) || base.lastUpdated,
  };
}
