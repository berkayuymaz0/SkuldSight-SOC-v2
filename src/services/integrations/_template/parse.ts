// Yeni entegrasyonlar için parse şablonu: istatistik, detay satırları ve geçmiş kırpma stub'ları.

export interface ProviderStats {
  malicious: number;
  suspicious: number;
  clean: number;
}

export interface DetailRow {
  id: string;
  value: string;
}

export interface ScanPayload {
  ok?: boolean;
  ioc?: string;
  iocKind?: string;
  stats?: ProviderStats;
  details?: DetailRow[];
  [key: string]: unknown;
}

// Sağlayıcı yanıtından motor istatistiklerini çıkarır (şablonda stub).
export function extractStats(_data: unknown): ProviderStats {
  return { malicious: 0, suspicious: 0, clean: 0 };
}

// ProviderStats sayaçlarına göre tehdit seviyesi üretir.
export function threatLevel(stats: ProviderStats): 'malicious' | 'suspicious' | 'clean' {
  if (stats.malicious > 0) {
    return 'malicious';
  }
  if (stats.suspicious > 0) {
    return 'suspicious';
  }
  return 'clean';
}

// IoC türüne göre popup detay satırları üretir (şablonda boş dizi).
export function extractIocDetails(_kind: string, _data: unknown): DetailRow[] {
  return [];
}

// Tarama payload'unu geçmiş kaydı limitlerine göre kırpar (şablonda passthrough).
export function trimPayloadForHistory(payload: ScanPayload | null | undefined): ScanPayload | null | undefined {
  return payload;
}

// Kırpılmış payload'dan geçmiş kaydı oluşturur.
export function buildRecentHistoryItem(payload: ScanPayload | null | undefined): ScanPayload | null {
  if (!payload?.ok) {
    return null;
  }
  return trimPayloadForHistory(payload) ?? null;
}
