// Skorlama motorunun kullandığı tehdit seviyesi, karar ve entegrasyon sinyali tipleri.

export type ThreatLevel = 'clean' | 'suspicious' | 'malicious' | 'unknown';

export interface Verdict {
  score: number;
  level: ThreatLevel;
  reasons: string[];
}

export interface VtSignals {
  malicious: number;
  suspicious: number;
  harmless: number;
  undetected: number;
  reputation?: number | null;
  threatLevel?: ThreatLevel;
}

export interface AbuseSignals {
  ok?: boolean;
  score?: number | null;
  totalReports?: number | null;
  threatLevel?: ThreatLevel;
}

export interface UsomSignals {
  ok?: boolean;
  listed?: boolean;
  criticality?: number | null;
  threatLevel?: ThreatLevel;
}

export interface IntegrationSignals {
  vt?: VtSignals;
  abuse?: AbuseSignals;
  usom?: UsomSignals;
}

export interface Weights {
  vt: {
    malicious: number;
    suspicious: number;
    reputation: number;
  };
  abuse: {
    score: number;
    reports: number;
  };
  usom: {
    listed: number;
    criticality: number;
  };
}
