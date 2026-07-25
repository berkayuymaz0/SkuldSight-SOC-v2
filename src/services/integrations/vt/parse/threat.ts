// VT attributes'tan tehdit şiddeti, sandbox, motor dökümü ve tehdit bağlamı çıkarır.

import type {
  AnalysisFreshness,
  DistinctLabel,
  EngineBreakdown,
  EngineRow,
  PopularThreatItem,
  SandboxVerdict,
  ThreatContext,
  ThreatSeverity,
} from './types';

// VT threat_severity bloğundan seviye, açıklama ve son analiz tarihini okur.
export function extractThreatSeverity(attrs: unknown): ThreatSeverity | null {
  if (!attrs || typeof attrs !== 'object') {
    return null;
  }
  const a = attrs as Record<string, unknown>;
  const ts = a.threat_severity;
  if (!ts || typeof ts !== 'object') {
    return null;
  }
  const t = ts as Record<string, unknown>;
  const level = t.threat_severity_level != null ? String(t.threat_severity_level) : '';
  if (!level) {
    return null;
  }
  return {
    level,
    description:
      t.level_description != null ? String(t.level_description).slice(0, 500) : '',
    lastAnalysisDate:
      t.last_analysis_date != null ? Number(t.last_analysis_date) : null,
  };
}

// Son analiz Unix zaman damgasının kaç gün önce olduğunu ve 90 gün üstü stale bayrağını hesaplar.
export function formatAnalysisFreshness(ts: unknown): AnalysisFreshness | null {
  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) {
    return null;
  }
  const ageMs = Date.now() - num * 1000;
  if (ageMs < 0) {
    return { days: 0, stale: false };
  }
  const days = Math.floor(ageMs / (24 * 60 * 60 * 1000));
  return { days, stale: days > 90 };
}

// sandbox_verdicts alanından sandbox adı, kategori ve malware isimlerini listeler.
export function extractSandboxVerdicts(attrs: unknown, max?: number): SandboxVerdict[] {
  if (!attrs || typeof attrs !== 'object') {
    return [];
  }
  const a = attrs as Record<string, unknown>;
  const sv = a.sandbox_verdicts;
  if (!sv || typeof sv !== 'object') {
    return [];
  }
  const lim = Number(max) > 0 ? Number(max) : 5;
  const out: SandboxVerdict[] = [];
  const keys = Object.keys(sv);
  for (let i = 0; i < keys.length && out.length < lim; i++) {
    const key = keys[i]!;
    const row = (sv as Record<string, unknown>)[key];
    if (!row || typeof row !== 'object') {
      continue;
    }
    const r = row as Record<string, unknown>;
    out.push({
      name: String(r.sandbox_name || key).slice(0, 80),
      category: r.category != null ? String(r.category) : '',
      confidence: r.confidence != null ? Number(r.confidence) : null,
      malwareNames: Array.isArray(r.malware_names)
        ? r.malware_names.slice(0, 3).map((n) => String(n))
        : [],
    });
  }
  return out;
}

// last_analysis_results'tan motor satırlarını ve bayraklayan satıcı sayısını üretir.
export function extractEngineBreakdown(
  attrs: unknown,
  opts?: { onlyFlagging?: boolean; maxRows?: number },
): EngineBreakdown {
  const options = opts ?? {};
  const onlyFlagging = options.onlyFlagging !== false;
  const maxRows = Number(options.maxRows) > 0 ? Number(options.maxRows) : 70;
  if (!attrs || typeof attrs !== 'object') {
    return { summary: { totalEngines: 0, vendorsFlagging: 0 }, engines: [] };
  }
  const a = attrs as Record<string, unknown>;
  const results = a.last_analysis_results;
  if (!results || typeof results !== 'object') {
    return { summary: { totalEngines: 0, vendorsFlagging: 0 }, engines: [] };
  }
  const keys = Object.keys(results);
  const engines: EngineRow[] = [];
  let flagging = 0;
  for (let i = 0; i < keys.length && engines.length < maxRows; i++) {
    const key = keys[i]!;
    const r = (results as Record<string, unknown>)[key];
    if (!r || typeof r !== 'object') {
      continue;
    }
    const row = r as Record<string, unknown>;
    const cat = row.category != null ? String(row.category) : '';
    if (onlyFlagging && cat !== 'malicious' && cat !== 'suspicious') {
      continue;
    }
    if (cat === 'malicious' || cat === 'suspicious') {
      flagging++;
    }
    engines.push({
      engine: String(row.engine_name || key).slice(0, 80),
      result: row.result != null ? String(row.result).slice(0, 200) : '',
      category: cat,
    });
  }
  engines.sort((eng1, eng2) => {
    const rank = (c: string) => {
      if (c === 'malicious') {
        return 0;
      }
      if (c === 'suspicious') {
        return 1;
      }
      return 2;
    };
    const d = rank(eng1.category) - rank(eng2.category);
    if (d !== 0) {
      return d;
    }
    return eng1.engine.localeCompare(eng2.engine);
  });
  return {
    summary: { totalEngines: keys.length, vendorsFlagging: flagging },
    engines,
  };
}

// VT reputation alanını sayı veya kısa metin olarak normalize eder.
export function extractReputation(attrs: unknown): number | string | null {
  if (!attrs || typeof attrs !== 'object') {
    return null;
  }
  const a = attrs as Record<string, unknown>;
  if (a.reputation === undefined || a.reputation === null || a.reputation === '') {
    return null;
  }
  const r = a.reputation;
  if (typeof r === 'number' && Number.isFinite(r)) {
    return r;
  }
  const n = Number(r);
  if (Number.isFinite(n)) {
    return n;
  }
  const s = String(r).trim().slice(0, 64);
  return s || null;
}

// popular_threat_name/category dizilerini value+count struct listesine dönüştürür.
export function mapPopularThreatItems(arr: unknown, max?: number): PopularThreatItem[] {
  const n = Number(max) > 0 ? Number(max) : 8;
  if (!Array.isArray(arr)) {
    return [];
  }
  return arr
    .slice(0, n)
    .map((x) => {
      if (!x || typeof x !== 'object') {
        return null;
      }
      const row = x as { value?: unknown; count?: unknown };
      const value = row.value != null ? String(row.value).trim().slice(0, 500) : '';
      if (!value) {
        return null;
      }
      return { value, count: Number(row.count) || 0 };
    })
    .filter((x): x is PopularThreatItem => !!x);
}

// VT konsensüs etiketi, popüler tehdit adları ve motor sonuçlarından tehdit özeti oluşturur.
export function extractThreatContext(
  attrs: unknown,
  opts?: { maxDistinctLabels?: number },
): ThreatContext {
  const options = opts ?? {};
  const maxDistinct = Number(options.maxDistinctLabels) > 0 ? Number(options.maxDistinctLabels) : 8;
  const a = attrs && typeof attrs === 'object' ? (attrs as Record<string, unknown>) : null;
  const results = a?.last_analysis_results;
  const ptc = a?.popular_threat_classification;
  const out: ThreatContext = {
    summary: {
      malicious: 0,
      suspicious: 0,
      totalEngines: 0,
      vendorsFlagging: 0,
    },
    suggestedLabel: '',
    popularNames: [],
    popularCategories: [],
    distinctLabels: [],
  };
  if (ptc && typeof ptc === 'object') {
    const p = ptc as Record<string, unknown>;
    const sug = p.suggested_threat_label;
    if (sug != null && String(sug).trim()) {
      out.suggestedLabel = String(sug).trim().slice(0, 2000);
    }
    out.popularNames = mapPopularThreatItems(p.popular_threat_name, 8);
    out.popularCategories = mapPopularThreatItems(p.popular_threat_category, 8);
  }
  const byNorm: Record<string, DistinctLabel> = {};
  if (results && typeof results === 'object') {
    const keys = Object.keys(results);
    out.summary.totalEngines = keys.length;
    let mal = 0;
    let susp = 0;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!;
      const r = (results as Record<string, unknown>)[key];
      if (!r || typeof r !== 'object') {
        continue;
      }
      const row = r as Record<string, unknown>;
      const cat = row.category;
      if (cat !== 'malicious' && cat !== 'suspicious') {
        continue;
      }
      if (cat === 'malicious') {
        mal++;
      } else {
        susp++;
      }
      const raw = row.result != null ? String(row.result).trim() : '';
      if (!raw) {
        continue;
      }
      const norm = raw.toLowerCase();
      if (!byNorm[norm]) {
        byNorm[norm] = { label: raw, count: 0 };
      }
      byNorm[norm].count++;
    }
    out.summary.malicious = mal;
    out.summary.suspicious = susp;
    out.summary.vendorsFlagging = mal + susp;
    out.distinctLabels = Object.keys(byNorm)
      .map((k) => byNorm[k]!)
      .sort((lbl1, lbl2) => lbl2.count - lbl1.count)
      .slice(0, maxDistinct);
  }
  return out;
}
