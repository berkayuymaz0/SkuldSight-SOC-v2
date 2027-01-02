// Tarama sonuçlarını geçmiş kaydı boyut limitlerine göre kırpar ve RecentHistoryItem üretir.

import {
  MAX_HISTORY_ENGINE_ROWS,
  MAX_HISTORY_MITRE_IDS,
  MAX_HISTORY_REL_ITEMS,
  MAX_HISTORY_REL_STR,
  type AbuseHistorySummary,
  type AnalysisFreshness,
  type DetailRow,
  type EngineBreakdown,
  type HeroSummary,
  type MitreTechniques,
  type RecentHistoryItem,
  type RelPreview,
  type RelPreviewItem,
  type SandboxVerdict,
  type ScanPayload,
  type ThreatContext,
  type ThreatSeverity,
  type UsomPayloadSummary,
} from '@/shared/scan/legacy-payload';
import type {
  ScanPresentationCardView,
  ScanPresentationView,
} from '@/shared/scan/presentation';
import {
  isAbusechSourceId,
  sanitizeAbusechReportUrl,
  type AbusechMatch,
  type AbusechResult,
  type AbusechSourceId,
} from '@/shared/integrations/abusech';
import { isKeylessSourceId, trimKeylessDetail } from '@/shared/integrations/keyless';
import { sanitizeOtxReportUrl } from '@/shared/integrations/otx';

const MAX_HISTORY_IOC_CHARS = 2048;
const MAX_HISTORY_PERMALINK_CHARS = 512;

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

function trimRelPreview(rel: RelPreview | null | undefined): RelPreview | undefined {
  if (!rel || typeof rel !== 'object') {
    return undefined;
  }
  return {
    ...rel,
    items: Array.isArray(rel.items) ? trimRelPreviewItems(rel.items) : [],
  };
}

function trimThreatContext(tc: ThreatContext | null | undefined): ThreatContext | undefined {
  if (!tc || typeof tc !== 'object') {
    return undefined;
  }
  return {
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

function trimHero(hero: HeroSummary | null | undefined): HeroSummary | undefined {
  if (!hero || typeof hero !== 'object') {
    return undefined;
  }
  return {
    subtitle: hero.subtitle ? String(hero.subtitle).slice(0, 220) : '',
    iocDisplay: hero.iocDisplay ? String(hero.iocDisplay).slice(0, MAX_HISTORY_IOC_CHARS) : '',
    tagChips: Array.isArray(hero.tagChips) ? hero.tagChips.slice(0, 12) : [],
    chips: Array.isArray(hero.chips) ? hero.chips.slice(0, 8) : [],
  };
}

function trimMitre(mt: MitreTechniques | null | undefined): MitreTechniques | undefined {
  if (!mt || typeof mt !== 'object') {
    return undefined;
  }
  return {
    ...mt,
    ids: Array.isArray(mt.ids) ? mt.ids.slice(0, MAX_HISTORY_MITRE_IDS) : [],
  };
}

function trimEngineBreakdown(eb: EngineBreakdown | null | undefined): EngineBreakdown | undefined {
  if (!eb || typeof eb !== 'object') {
    return undefined;
  }
  return {
    summary: eb.summary || { totalEngines: 0, vendorsFlagging: 0 },
    engines: Array.isArray(eb.engines) ? eb.engines.slice(0, MAX_HISTORY_ENGINE_ROWS) : [],
  };
}

function trimSandboxVerdicts(rows: SandboxVerdict[] | null | undefined): SandboxVerdict[] | undefined {
  if (!Array.isArray(rows) || rows.length === 0) {
    return undefined;
  }
  return rows.slice(0, 12).map((row) => ({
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

function trimAnalysisFreshness(
  af: AnalysisFreshness | null | undefined,
): AnalysisFreshness | undefined {
  if (!af || typeof af !== 'object') {
    return undefined;
  }
  const days = Number(af.days);
  return {
    days: Number.isFinite(days) ? days : 0,
    stale: af.stale === true,
  };
}

function trimThreatSeverity(sev: ThreatSeverity | null | undefined): ThreatSeverity | undefined {
  if (!sev || typeof sev !== 'object') {
    return undefined;
  }
  return {
    level: sev.level ? String(sev.level).slice(0, 40) : '',
    description: sev.description ? String(sev.description).slice(0, 280) : '',
    lastAnalysisDate:
      sev.lastAnalysisDate != null && Number.isFinite(Number(sev.lastAnalysisDate))
        ? Number(sev.lastAnalysisDate)
        : null,
  };
}

function trimDetails(details: DetailRow[] | null | undefined): DetailRow[] | undefined {
  if (!Array.isArray(details) || details.length === 0) {
    return undefined;
  }
  return details.slice(0, MAX_HISTORY_ENGINE_ROWS).map((row) => ({
    id: String(row?.id || '').slice(0, 80),
    value: String(row?.value ?? '').slice(0, 512),
  }));
}

/**
 * VT presentation card detail for history — lightweight stub only.
 * Rich VT fields live on the flat RecentHistoryItem (quota: avoid flat+presentation double-write).
 * Reopen dual-reads flat via resolveVtUiField / seedPayloadFromVtPresentation.
 */
function trimVtDetailForHistory(
  detail: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!detail) {
    return null;
  }
  const slim: Record<string, unknown> = {};
  if (detail.stats && typeof detail.stats === 'object') {
    slim.stats = detail.stats;
  }
  if (detail.threatLevelVt) {
    slim.threatLevelVt = detail.threatLevelVt;
  }
  if (detail.threatLevel) {
    slim.threatLevel = detail.threatLevel;
  }
  if (detail.vtUnavailable === true) {
    slim.vtUnavailable = true;
  }
  if (detail.permalink) {
    slim.permalink = String(detail.permalink).slice(0, MAX_HISTORY_PERMALINK_CHARS);
  }
  return Object.keys(slim).length ? slim : null;
}

/** When ADR-010 wire is sparse, copy VT presentation detail onto flat for list/reopen. */
export function seedPayloadFromVtPresentation(
  payload: ScanPayload,
  presentation: ScanPresentationView | null | undefined,
): ScanPayload {
  const vtCard = presentation?.cards?.find((c) => c.id === 'vt');
  const detail = asRecord(vtCard?.detail);
  if (!detail) {
    return payload;
  }
  const out: ScanPayload = { ...payload };
  if (!out.stats && detail.stats && typeof detail.stats === 'object') {
    out.stats = detail.stats as ScanPayload['stats'];
  }
  if (!out.permalink && detail.permalink) {
    out.permalink = String(detail.permalink);
  }
  if ((out.reputation === undefined || out.reputation === null) && detail.reputation != null) {
    out.reputation = detail.reputation as ScanPayload['reputation'];
  }
  if (!out.hero && detail.hero) {
    out.hero = detail.hero as HeroSummary;
  }
  if ((!Array.isArray(out.details) || out.details.length === 0) && Array.isArray(detail.details)) {
    out.details = detail.details as DetailRow[];
  }
  if (!out.threatContext && detail.threatContext) {
    out.threatContext = detail.threatContext as ThreatContext;
  }
  if (!out.extendedThreatLabels && detail.extendedThreatLabels === true) {
    out.extendedThreatLabels = true;
  }
  if (!out.engineBreakdown && detail.engineBreakdown) {
    out.engineBreakdown = detail.engineBreakdown as EngineBreakdown;
  }
  if (!out.relationshipPreview && detail.relationshipPreview) {
    out.relationshipPreview = detail.relationshipPreview as RelPreview;
  }
  if (!out.relationshipPreviewSecondary && detail.relationshipPreviewSecondary) {
    out.relationshipPreviewSecondary = detail.relationshipPreviewSecondary as RelPreview;
  }
  if (!out.mitreTechniques && detail.mitreTechniques) {
    out.mitreTechniques = detail.mitreTechniques as MitreTechniques;
  }
  if (
    (!Array.isArray(out.sandboxVerdicts) || out.sandboxVerdicts.length === 0) &&
    Array.isArray(detail.sandboxVerdicts)
  ) {
    out.sandboxVerdicts = detail.sandboxVerdicts as SandboxVerdict[];
  }
  if (!out.analysisFreshness && detail.analysisFreshness) {
    out.analysisFreshness = detail.analysisFreshness as AnalysisFreshness;
  }
  if (!out.vtObjectId && detail.vtObjectId) {
    out.vtObjectId = String(detail.vtObjectId);
  }
  if (!out.vtUnavailable && detail.vtUnavailable === true) {
    out.vtUnavailable = true;
  }
  if (!out.threatLevelVt && detail.threatLevelVt) {
    out.threatLevelVt = detail.threatLevelVt as ScanPayload['threatLevelVt'];
  }
  if (!out.threatSeverity && detail.threatSeverity) {
    out.threatSeverity = detail.threatSeverity as ThreatSeverity;
  }
  return out;
}

// Başarılı tarama payload'unu geçmiş storage limitlerine uygun hale getirir.
export function trimPayloadForHistory(payload: ScanPayload | null | undefined): ScanPayload | null | undefined {
  if (!payload || !payload.ok) {
    return payload;
  }
  // ADR-010 sparse wire: seed flat from rich VT presentation BEFORE stubbing cards,
  // so context sticky / reopen can dual-read hero/details/rel via flat.
  const rawPresentation =
    (payload as ScanPayload & { presentation?: ScanPresentationView }).presentation;
  const seeded = seedPayloadFromVtPresentation(payload, rawPresentation);
  const out: ScanPayload = { ...seeded };
  if (out.ioc != null) {
    out.ioc = String(out.ioc).slice(0, MAX_HISTORY_IOC_CHARS);
  }
  if (out.permalink != null) {
    out.permalink = String(out.permalink).slice(0, MAX_HISTORY_PERMALINK_CHARS);
  }
  // SW-internal byIntegration duplicates rich provider data and is not a storage DTO.
  delete (out as ScanPayload & { scanResult?: unknown }).scanResult;
  const rel = trimRelPreview(out.relationshipPreview);
  if (rel) {
    out.relationshipPreview = rel;
  }
  const tc = trimThreatContext(out.threatContext);
  if (tc) {
    out.threatContext = tc;
  }
  const mitre = trimMitre(out.mitreTechniques);
  if (mitre) {
    out.mitreTechniques = mitre;
  }
  const hero = trimHero(out.hero);
  if (hero) {
    out.hero = hero;
  }
  const rel2 = trimRelPreview(out.relationshipPreviewSecondary);
  if (rel2) {
    out.relationshipPreviewSecondary = rel2;
  }
  const eb = trimEngineBreakdown(out.engineBreakdown);
  if (eb) {
    out.engineBreakdown = eb;
  }
  const details = trimDetails(out.details);
  if (details) {
    out.details = details;
  }
  const sev = trimThreatSeverity(out.threatSeverity);
  if (sev) {
    out.threatSeverity = sev;
  }
  // Context sticky + recent history share this path — stub heavy VT presentation detail.
  if (out.presentation) {
    const slim = trimPresentationForHistory(out.presentation);
    if (slim) {
      out.presentation = slim;
    } else {
      delete out.presentation;
    }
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
    const errorVars = trimErrorVars(a.errorVars);
    return {
      ok: false,
      error: a.error ? String(a.error).slice(0, 120) : 'failed',
      ...(a.errorKey ? { errorKey: String(a.errorKey).slice(0, 80) } : {}),
      ...(errorVars ? { errorVars } : {}),
    };
  }
  return {
    ok: true,
    score: a.score,
    totalReports: a.totalReports,
    windowDays: a.windowDays,
    overallDays: a.overallDays,
    includeReports: a.includeReports === true,
    ...(a.reportsUnavailable === true ? { reportsUnavailable: true } : {}),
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
    const errorVars = trimErrorVars(u.errorVars);
    return {
      ok: false,
      applicable: u.applicable !== false,
      listed: false,
      error: u.error ? String(u.error).slice(0, 120) : 'failed',
      ...(u.errorKey ? { errorKey: String(u.errorKey).slice(0, 80) } : {}),
      ...(errorVars ? { errorVars } : {}),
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

function asRecord(v: unknown): Record<string, unknown> | undefined {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    return v as Record<string, unknown>;
  }
  return undefined;
}

/** Canonical-only peers have no flat fallback when context/history results are reopened. */
function trimAbusechForHistory(value: unknown, id: AbusechSourceId): AbusechResult | null {
  const detail = asRecord(value);
  if (detail?.ok !== true || !Array.isArray(detail.matches)) return null;
  const text = (value: unknown, max = 256): string =>
    typeof value === 'string' ? value.slice(0, max) : '';
  // Cap early — avoid filter/map over unbounded provider match arrays.
  const matches: AbusechMatch[] = [];
  for (const value of detail.matches) {
    if (matches.length >= 10) {
      break;
    }
    const row = asRecord(value);
    if (!row) {
      continue;
    }
    matches.push({
      indicator: text(row.indicator, 2048),
      malware: text(row.malware),
      threatType: text(row.threatType),
      firstSeen: text(row.firstSeen, 40),
      lastSeen: text(row.lastSeen, 40),
      ...(typeof row.confidence === 'number' && Number.isFinite(row.confidence)
        ? { confidence: Math.min(100, Math.max(0, row.confidence)) } : {}),
      tags: Array.isArray(row.tags)
        ? row.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 12).map(tag => text(tag, 80)) : [],
      reporter: text(row.reporter),
      status: text(row.status),
      fileName: text(row.fileName),
      fileType: text(row.fileType),
      reportUrl: sanitizeAbusechReportUrl(row.reportUrl, id),
    });
  }
  return { ok: true, found: detail.found === true, matches };
}

function trimUrlscanForHistory(value: unknown): Record<string, unknown> | null {
  const detail = asRecord(value);
  if (!detail) return null;
  if (detail.ok !== true) {
    return {
      ok: false,
      error: String(detail.error || 'failed').slice(0, 120),
      ...(detail.errorKey ? { errorKey: String(detail.errorKey).slice(0, 80) } : {}),
    };
  }
  const latest = asRecord(detail.latest);
  return {
    ok: true,
    found: detail.found === true,
    total: Number.isFinite(Number(detail.total)) ? Math.max(0, Number(detail.total)) : 0,
    classification: String(detail.classification || 'unknown').slice(0, 20),
    searchDateLimitDays:
      detail.searchDateLimitDays == null ? null : Number(detail.searchDateLimitDays),
    latest: latest
      ? {
          uuid: String(latest.uuid || '').slice(0, 64),
          scannedAt: String(latest.scannedAt || '').slice(0, 40),
          submittedUrl: String(latest.submittedUrl || '').slice(0, 2048),
          pageUrl: String(latest.pageUrl || '').slice(0, 2048),
          source: String(latest.source || '').slice(0, 80),
          method: String(latest.method || '').slice(0, 40),
          tags: Array.isArray(latest.tags)
            ? latest.tags.slice(0, 12).map((item) => String(item).slice(0, 80))
            : [],
          domain: String(latest.domain || '').slice(0, 253),
          ip: String(latest.ip || '').slice(0, 64),
          title: String(latest.title || '').slice(0, 240),
          country: String(latest.country || '').slice(0, 8),
          server: String(latest.server || '').slice(0, 120),
          redirected: String(latest.redirected || '').slice(0, 40),
          httpStatus: String(latest.httpStatus || '').slice(0, 16),
          domainAgeDays:
            typeof latest.domainAgeDays === 'number' ? latest.domainAgeDays : null,
          asn: String(latest.asn || '').slice(0, 40),
          asnName: String(latest.asnName || '').slice(0, 160),
          ptr: String(latest.ptr || '').slice(0, 253),
          requestCount:
            typeof latest.requestCount === 'number' ? latest.requestCount : null,
          uniqueIpCount:
            typeof latest.uniqueIpCount === 'number' ? latest.uniqueIpCount : null,
          uniqueCountryCount:
            typeof latest.uniqueCountryCount === 'number' ? latest.uniqueCountryCount : null,
          dataLength: typeof latest.dataLength === 'number' ? latest.dataLength : null,
          tlsIssuer: String(latest.tlsIssuer || '').slice(0, 180),
          tlsValidDays:
            typeof latest.tlsValidDays === 'number' ? latest.tlsValidDays : null,
          tlsAgeDays: typeof latest.tlsAgeDays === 'number' ? latest.tlsAgeDays : null,
          tlsValidFrom: String(latest.tlsValidFrom || '').slice(0, 40),
          score: typeof latest.score === 'number' ? latest.score : null,
          malicious: typeof latest.malicious === 'boolean' ? latest.malicious : null,
          categories: Array.isArray(latest.categories)
            ? latest.categories.slice(0, 12).map((item) => String(item).slice(0, 80))
            : [],
          brands: Array.isArray(latest.brands)
            ? latest.brands.slice(0, 8).map((item) => String(item).slice(0, 120))
            : [],
          resultUrl: String(latest.resultUrl || '').slice(0, 512),
        }
      : null,
  };
}

const MAX_HISTORY_ERROR_VARS = 8;

/** Keep bounded OTX context when reopening recent scans in popup/side panel. */
function trimOtxForHistory(raw: unknown): Record<string, unknown> | null {
  const detail = asRecord(raw);
  if (!detail || detail.ok !== true) return null;
  const text = (value: unknown, max: number) => typeof value === 'string' ? value.slice(0, max) : '';
  const strings = (value: unknown, max: number) => Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string').slice(0, max).map(item => item.slice(0, 200)) : [];
  return { ok: true, found: detail.found === true,
    indicator: text(detail.indicator, MAX_HISTORY_IOC_CHARS), indicatorType: text(detail.indicatorType, 20),
    pulseCount: typeof detail.pulseCount === 'number' && Number.isFinite(detail.pulseCount) ? Math.max(0, detail.pulseCount) : 0,
    country: text(detail.country, 100), asn: text(detail.asn, 160),
    validation: strings(detail.validation, 10), reportUrl: sanitizeOtxReportUrl(detail.reportUrl),
    pulses: Array.isArray(detail.pulses) ? detail.pulses.slice(0, 3).map(asRecord).filter(pulse => !!pulse).map(pulse => ({
      id: text(pulse.id, 24), name: text(pulse.name, 200), description: text(pulse.description, 600),
      author: text(pulse.author, 100), createdAt: text(pulse.createdAt, 40), modifiedAt: text(pulse.modifiedAt, 40),
      active: typeof pulse.active === 'boolean' ? pulse.active : null, tags: strings(pulse.tags, 15),
      reportUrl: sanitizeOtxReportUrl(pulse.reportUrl),
    })) : [],
  };
}
const MAX_HISTORY_ERROR_VAR_STR = 200;
const MAX_HISTORY_ERROR_VAR_KEY = 40;

/** i18n error interpolation vars — cap key/value count and length for history storage. */
export function trimErrorVars(
  vars: Record<string, string | number> | null | undefined,
): Record<string, string | number> | undefined {
  if (!vars || typeof vars !== 'object') {
    return undefined;
  }
  const entries = Object.entries(vars).slice(0, MAX_HISTORY_ERROR_VARS);
  if (!entries.length) {
    return undefined;
  }
  const out: Record<string, string | number> = {};
  for (const [key, value] of entries) {
    const k = String(key).slice(0, MAX_HISTORY_ERROR_VAR_KEY);
    out[k] =
      typeof value === 'number' && Number.isFinite(value)
        ? value
        : String(value).slice(0, MAX_HISTORY_ERROR_VAR_STR);
  }
  return out;
}

/** Slim presentation for recent history — drop legacy/byIntegration and heavy detail. */
export function trimPresentationForHistory(
  presentation: ScanPresentationView | null | undefined,
): ScanPresentationView | null {
  if (!presentation?.cards?.length) {
    return null;
  }
  const cards: ScanPresentationCardView[] = presentation.cards.map((card) => {
    const out: ScanPresentationCardView = {
      id: String(card.id || ''),
      status: card.status,
      detail: null,
    };
    if (card.signals && typeof card.signals === 'object') {
      out.signals = { ...card.signals };
    }
    if (card.error) {
      out.error = String(card.error).slice(0, 120);
    }
    if (card.errorKey) {
      out.errorKey = String(card.errorKey).slice(0, 80);
    }
    const cardErrorVars = trimErrorVars(card.errorVars);
    if (cardErrorVars) {
      out.errorVars = cardErrorVars;
    }

    if (card.id === 'abuse') {
      const detail = asRecord(card.detail);
      const abuseRaw = detail?.abuseipdb ?? detail;
      const abuseHist = trimAbuseForHistory(abuseRaw);
      if (abuseHist) {
        out.detail = { abuseipdb: abuseHist };
      }
    } else if (card.id === 'usom') {
      const detail = asRecord(card.detail);
      const usomRaw = detail?.usom ?? detail;
      const usomHist = trimUsomForHistory(usomRaw);
      if (usomHist) {
        out.detail = { usom: usomHist };
      }
    } else if (card.id === 'vt') {
      out.detail = trimVtDetailForHistory(asRecord(card.detail));
    } else if (isAbusechSourceId(card.id)) {
      const detail = asRecord(card.detail);
      out.detail = trimAbusechForHistory(detail?.[card.id] ?? detail, card.id);
    } else if (card.id === 'otx') {
      const detail = asRecord(card.detail);
      out.detail = trimOtxForHistory(detail?.otx ?? detail);
    } else if (isKeylessSourceId(card.id)) {
      const detail = asRecord(card.detail);
      out.detail = trimKeylessDetail(detail?.[card.id] ?? detail);
    } else if (card.id === 'urlscan') {
      const detail = asRecord(card.detail);
      const urlscanRaw = detail?.urlscan ?? detail;
      const urlscanHist = trimUrlscanForHistory(urlscanRaw);
      if (urlscanHist) {
        out.detail = { urlscan: urlscanHist };
      }
    }
    return out;
  });

  const view: ScanPresentationView = {
    ioc: String(presentation.ioc || '').slice(0, MAX_HISTORY_IOC_CHARS),
    iocKind: String(presentation.iocKind || ''),
    ok: presentation.ok !== false,
    cards,
  };
  if (presentation.aggregateThreat) {
    view.aggregateThreat = String(presentation.aggregateThreat);
  }
  if (presentation.error) {
    view.error = String(presentation.error).slice(0, 120);
  }
  if (presentation.errorKey) {
    view.errorKey = String(presentation.errorKey).slice(0, 80);
  }
  const viewErrorVars = trimErrorVars(presentation.errorVars);
  if (viewErrorVars) {
    view.errorVars = viewErrorVars;
  }
  return view;
}

// Kırpılmış tarama payload'undan zaman damgalı geçmiş kaydı oluşturur.
export function buildRecentHistoryItem(payload: ScanPayload | null | undefined): RecentHistoryItem | null {
  if (!payload || !payload.ok) {
    return null;
  }
  const rawPresentation =
    (payload as ScanPayload & { presentation?: ScanPresentationView }).presentation;
  // trimPayloadForHistory already seeds flat from VT presentation — do not double-seed.
  const trimmed = trimPayloadForHistory(payload);
  if (!trimmed) {
    return null;
  }
  const item: RecentHistoryItem = {
    ts: Date.now(),
    ioc: trimmed.ioc ? String(trimmed.ioc).slice(0, MAX_HISTORY_IOC_CHARS) : trimmed.ioc,
    kind: trimmed.iocKind,
    stats: trimmed.stats,
    permalink: trimmed.permalink
      ? String(trimmed.permalink).slice(0, MAX_HISTORY_PERMALINK_CHARS)
      : trimmed.permalink,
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
  if (trimmed.engineBreakdown) {
    item.engineBreakdown = trimmed.engineBreakdown;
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
  const sandbox = trimSandboxVerdicts(trimmed.sandboxVerdicts);
  if (sandbox) {
    item.sandboxVerdicts = sandbox;
  }
  const freshness = trimAnalysisFreshness(trimmed.analysisFreshness);
  if (freshness) {
    item.analysisFreshness = freshness;
  }
  if (trimmed.vtObjectId) {
    item.vtObjectId = String(trimmed.vtObjectId).slice(0, 128);
  }
  if (trimmed.vtUnavailable) {
    item.vtUnavailable = true;
  }
  const presentation = trimPresentationForHistory(rawPresentation ?? trimmed.presentation);
  if (presentation) {
    item.presentation = presentation;
  }
  return item;
}
