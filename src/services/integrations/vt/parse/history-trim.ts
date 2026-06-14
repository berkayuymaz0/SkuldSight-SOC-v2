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
  return item;
}
