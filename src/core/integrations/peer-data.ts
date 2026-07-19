// Chrome-free core envelope — peer lookup data (UI + services via shared re-export).

/**
 * Cross-peer signal alanları (hero, aggregateThreat).
 * Provider-özel zengin veri `PeerLookupData.detail` içindedir.
 */
export interface PeerSignals {
  threatLevel?: string;
  /** 0–100 benzeri provider skoru (ör. AbuseIPDB). */
  score?: number;
  /** Blocklist tarzı eşleşme. */
  listed?: boolean;
}

/**
 * Her plugin `lookup` çıktısının `data` alanı.
 * `detail` plugin modülünde tiplenir; fan-out/compose yalnız signals okur.
 */
export interface PeerLookupData<TDetail = unknown> {
  signals?: PeerSignals;
  detail: TDetail;
}

/** Bilinen envelope mı? (legacy flat data uyumu için). */
export function isPeerLookupData(value: unknown): value is PeerLookupData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  return 'detail' in value;
}

/**
 * Envelope veya legacy düz objeden detail + signals çıkarır.
 * Geçiş döneminde VT/Abuse/USOM hâlâ düz alanlar taşıyabilir.
 */
export function unwrapPeerData(data: unknown): {
  signals?: PeerSignals;
  detail: unknown;
} {
  if (data == null) {
    return { detail: undefined };
  }
  if (isPeerLookupData(data)) {
    return {
      signals: data.signals,
      detail: data.detail,
    };
  }
  const raw = data as Record<string, unknown>;
  const signals: PeerSignals = {};
  if (typeof raw.threatLevel === 'string') {
    signals.threatLevel = raw.threatLevel;
  } else if (typeof raw.threatLevelAbuse === 'string') {
    signals.threatLevel = raw.threatLevelAbuse;
  } else if (typeof raw.threatLevelUsom === 'string') {
    signals.threatLevel = raw.threatLevelUsom;
  } else if (typeof raw.threatLevelVt === 'string') {
    signals.threatLevel = raw.threatLevelVt;
  }
  if (typeof raw.score === 'number') {
    signals.score = raw.score;
  } else if (
    raw.abuseipdb &&
    typeof raw.abuseipdb === 'object' &&
    typeof (raw.abuseipdb as { score?: unknown }).score === 'number'
  ) {
    signals.score = (raw.abuseipdb as { score: number }).score;
  }
  if (typeof raw.listed === 'boolean') {
    signals.listed = raw.listed;
  } else if (
    raw.usom &&
    typeof raw.usom === 'object' &&
    typeof (raw.usom as { listed?: unknown }).listed === 'boolean'
  ) {
    signals.listed = (raw.usom as { listed: boolean }).listed;
  }
  const hasSignals = Object.keys(signals).length > 0;
  return {
    signals: hasSignals ? signals : undefined,
    detail: data,
  };
}

export function peerData<TDetail>(
  detail: TDetail,
  signals?: PeerSignals,
): PeerLookupData<TDetail> {
  return signals ? { signals, detail } : { detail };
}
