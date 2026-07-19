// Tarama sonuçlarını geçmiş kaydı boyut limitlerine göre kırpar ve RecentHistoryItem üretir.

import {
  MAX_HISTORY_ENGINE_ROWS,
  MAX_HISTORY_MITRE_IDS,
  MAX_HISTORY_REL_ITEMS,
  MAX_HISTORY_REL_STR,
} from './types';
import type {
  AbuseHistorySummary,
  RecentHistoryItem,
  RelPreviewItem,
  ScanPayload,
  UsomPayloadSummary,
} from './types';

// Relationship preview öğelerini geçmiş limitlerine göre kısaltır.
function trimRelPreviewItems(items: RelPreviewItem[]): RelPreviewItem[] {
  return items.slice(0, MAX_HISTORY_REL_ITEMS).map((it) => {
    if (it && typeof it === 'object' && it.label) {
      return {
        label: String(it.label).slice(0, MAX_HISTORY_REL_STR),
        malicious: Number(it.malicious) || 0,
        suspicious: Number(it.suspicious) || 0,
        iocKind: it.iocKind ? String(it.iocKind) : '',
      };
    }
    return { label: String(it).slice(0, MAX_HISTORY_REL_STR), malicious: 0, suspicious: 0, iocKind: '' };
  });
}

// Başarılı tarama payload'unu geçmiş storage limitlerine uygun hale getirir.
export function trimPayloadForHistory(payload: ScanPayload | null | undefined): ScanPayload | null | undefined {
  if (!payload || !payload.ok) {
    return payload;
  }
  const out: ScanPayload = { ...payload };
  if (out.relationshipPreview && Array.isArray(out.relationshipPreview.items)) {
    out.relationshipPreview = {
      ...out.relationshipPreview,
      items: trimRelPreviewItems(out.relationshipPreview.items),
    };
  }
  if (out.threatContext) {
    const tc = out.threatContext;
    out.threatContext = {
      summary: tc.summary || {
        malicious: 0,
        suspicious: 0,
        totalEngines: 0,
        vendorsFlagging: 0,
      },
      suggestedLabel: tc.suggestedLabel ? String(tc.suggestedLabel).slice(0, 500) : '',
      popularNames: Array.isArray(tc.popularNames) ? tc.popularNames.slice(0, 8) : [],
      popularCategories: Array.isArray(tc.popularCategories)
        ? tc.popularCategories.slice(0, 8)
        : [],
      distinctLabels: Array.isArray(tc.distinctLabels)
        ? tc.distinctLabels.slice(0, MAX_HISTORY_ENGINE_ROWS)
        : [],
    };
  }
  if (out.mitreTechniques?.ids) {
    out.mitreTechniques = {
      ...out.mitreTechniques,
      ids: out.mitreTechniques.ids.slice(0, MAX_HISTORY_MITRE_IDS),
    };
  }
  if (out.hero && typeof out.hero === 'object') {
    out.hero = {
      subtitle: out.hero.subtitle ? String(out.hero.subtitle).slice(0, 220) : '',
      iocDisplay: out.hero.iocDisplay ? String(out.hero.iocDisplay).slice(0, 2048) : '',
      tagChips: Array.isArray(out.hero.tagChips) ? out.hero.tagChips.slice(0, 12) : [],
      chips: Array.isArray(out.hero.chips) ? out.hero.chips.slice(0, 8) : [],
    };
  }
  if (out.relationshipPreviewSecondary?.items) {
    out.relationshipPreviewSecondary = {
      ...out.relationshipPreviewSecondary,
      items: trimRelPreviewItems(out.relationshipPreviewSecondary.items),
    };
  }
  return out;
}

// AbuseIPDB özetini geçmiş kaydına sığacak alanlarla sınırlar.
export function trimAbuseForHistory(abuse: unknown): AbuseHistorySummary | null {
  if (!abuse || typeof abuse !== 'object') {
    return null;
  }
  const a = abuse as AbuseHistorySummary;
  if (a.ok !== true) {
    return {
      ok: false,
      error: a.error ? String(a.error).slice(0, 120) : 'failed',
    };
  }
  return {
    ok: true,
    score: a.score,
    totalReports: a.totalReports,
    windowDays: a.windowDays,
    overallDays: a.overallDays,
    includeReports: a.includeReports === true,
    windowReportTotal: a.windowReportTotal,
    fetchedReports: a.fetchedReports,
    lastReportedAt: a.lastReportedAt ? String(a.lastReportedAt).slice(0, 40) : null,
    abuseLink: a.abuseLink ? String(a.abuseLink).slice(0, 256) : '',
    categoryBreakdown: Array.isArray(a.categoryBreakdown)
      ? a.categoryBreakdown.slice(0, 8).map((c) => ({
          categoryId: c.categoryId,
          categoryName: String(c.categoryName || '').slice(0, 80),
          count: Number(c.count) || 0,
        }))
      : [],
  };
}

/** USOM özetini geçmiş kaydı limitlerine göre kısıtlar. */
export function trimUsomForHistory(usom: unknown): UsomPayloadSummary | null {
  if (!usom || typeof usom !== 'object') {
    return null;
  }
  const u = usom as UsomPayloadSummary;
  if (u.ok !== true) {
    return {
      ok: false,
      applicable: u.applicable !== false,
      listed: false,
      error: u.error ? String(u.error).slice(0, 120) : 'failed',
    };
  }
  let match: unknown;
  if (u.match && typeof u.match === 'object' && !Array.isArray(u.match)) {
    const m = u.match as Record<string, unknown>;
    match = {
      url: m.url != null ? String(m.url).slice(0, 512) : undefined,
      type: m.type != null ? String(m.type).slice(0, 80) : undefined,
      source: m.source != null ? String(m.source).slice(0, 120) : undefined,
      desc: m.desc != null ? String(m.desc).slice(0, 280) : undefined,
      date: m.date != null ? String(m.date).slice(0, 40) : undefined,
      criticality: m.criticality,
      id: m.id != null ? String(m.id).slice(0, 64) : undefined,
    };
  }
  return {
    ok: true,
    applicable: u.applicable !== false,
    listed: u.listed === true,
    totalCount: typeof u.totalCount === 'number' ? u.totalCount : undefined,
    criticality: u.criticality ?? null,
    ...(match !== undefined ? { match } : {}),
  };
}

// Kırpılmış tarama payload'undan zaman damgalı geçmiş kaydı oluşturur.
export function buildRecentHistoryItem(payload: ScanPayload | null | undefined): RecentHistoryItem | null {
  if (!payload || !payload.ok) {
    return null;
  }
  const trimmed = trimPayloadForHistory(payload);
  if (!trimmed) {
    return null;
  }
  const item: RecentHistoryItem = {
    ts: Date.now(),
    ioc: trimmed.ioc,
    kind: trimmed.iocKind,
    stats: trimmed.stats,
    permalink: trimmed.permalink,
    threatLevel: trimmed.threatLevel,
    details: Array.isArray(trimmed.details) ? trimmed.details : [],
  };
  if (trimmed.reputation !== undefined && trimmed.reputation !== null) {
    item.reputation = trimmed.reputation;
  }
  if (trimmed.hero) {
    item.hero = trimmed.hero;
  }
  if (trimmed.threatContext) {
    item.threatContext = trimmed.threatContext;
  }
  if (trimmed.extendedThreatLabels) {
    item.extendedThreatLabels = true;
  }
  if (trimmed.relationshipPreview) {
    item.relationshipPreview = trimmed.relationshipPreview;
  }
  if (trimmed.relationshipPreviewSecondary) {
    item.relationshipPreviewSecondary = trimmed.relationshipPreviewSecondary;
  }
  if (trimmed.mitreTechniques) {
    item.mitreTechniques = trimmed.mitreTechniques;
  }
  if (trimmed.iocKind === 'ip') {
    const abuseHist = trimAbuseForHistory(trimmed.abuseipdb);
    if (abuseHist) {
      item.abuseipdb = abuseHist;
    }
    if (trimmed.threatLevelVt) {
      item.threatLevelVt = trimmed.threatLevelVt;
    }
    if (trimmed.threatLevelAbuse) {
      item.threatLevelAbuse = trimmed.threatLevelAbuse;
    }
  }
  const usomHist = trimUsomForHistory(trimmed.usom);
  if (usomHist) {
    item.usom = usomHist;
  }
  if (trimmed.threatLevelUsom) {
    item.threatLevelUsom = trimmed.threatLevelUsom;
  }
  if (Array.isArray(trimmed.sandboxVerdicts) && trimmed.sandboxVerdicts.length > 0) {
    item.sandboxVerdicts = trimmed.sandboxVerdicts.slice(0, 12).map((row) => ({
      name: row.name ? String(row.name).slice(0, 80) : '',
      category: row.category ? String(row.category).slice(0, 40) : '',
      confidence:
        row.confidence != null && Number.isFinite(Number(row.confidence))
          ? Number(row.confidence)
          : null,
      malwareNames: Array.isArray(row.malwareNames)
        ? row.malwareNames.slice(0, 6).map((n) => String(n).slice(0, 80))
        : [],
    }));
  }
  if (trimmed.analysisFreshness && typeof trimmed.analysisFreshness === 'object') {
    const days = Number(trimmed.analysisFreshness.days);
    item.analysisFreshness = {
      days: Number.isFinite(days) ? days : 0,
      stale: trimmed.analysisFreshness.stale === true,
    };
  }
  if (trimmed.vtObjectId) {
    item.vtObjectId = String(trimmed.vtObjectId).slice(0, 128);
  }
  if (trimmed.vtUnavailable) {
    item.vtUnavailable = true;
  }
  return item;
}
