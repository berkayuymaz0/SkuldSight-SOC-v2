// Extension bileşenleri arası mesaj tiplerini, Zod şemalarını ve sendMessage/onMessage API'sini tanımlar.
// Background handler'ların beklediği payload ve response sözleşmesi burada merkezileştirilir.

import type { ConnectionProbe, NetworkStats } from '@/shared/integrations/network-outcome';
import { defineExtensionMessaging } from '@webext-core/messaging';
import { z } from 'zod';

import {
  batchSummarySchema,
  contentSettingsSchema,
  getVtQuotasResponseSchema,
  newsFeedResponseSchema,
} from '@/core/schemas';
import { annotationTargetSchema } from '@/core/schemas/annotation';
import { scanPortResultBodySchema } from '@/core/schemas/scan-port-wire';
import { MAX_IMPORT_ROWS, type Annotation, type AnnotationImportSummary } from '@/shared/annotations';
import {
  CONTENT_PANEL_SCALE_MAX,
  CONTENT_PANEL_SCALE_MIN,
} from '@/shared/content-panel-scale';
import { INTEGRATION_IDS, VAULT_INTEGRATION_IDS } from '@/shared/integrations/catalog';
import { isCve, MAX_VULN_LEVELS, MAX_VULN_QUERY, type VulnBrief, type VulnCard, type VulnDetail, type VulnState } from '@/shared/vulns';

export {
  CONTENT_SETTINGS_KEYS,
  type ContentSettingsKey,
} from '@/shared/storage-keys';

// ── Payload schemas ──────────────────────────────────────────────────────────

export const getContentSettingsPayloadSchema = z.undefined().optional();
export const getQueuePayloadSchema = z.undefined().optional();
export const getNewsPayloadSchema = z.undefined().optional();

export const autoRefreshPayloadSchema = z
  .object({
    autoRefresh: z.boolean().optional(),
  })
  .optional();

export const getRecentHistoryPayloadSchema = z.undefined().optional();
export const getBatchHistoryPayloadSchema = z.undefined().optional();

export { batchSummarySchema, batchSummaryCountsSchema } from '@/core/schemas/batch-summary';

export const saveBatchHistoryPayloadSchema = z.object({
  summary: batchSummarySchema,
});

export const clearHistorySectionPayloadSchema = z.object({
  section: z.enum(['batch', 'general']).optional(),
});

export const vtReanalyzePayloadSchema = z.object({
  iocKind: z.enum(['ip', 'domain', 'url', 'file']),
  ioc: z.string().min(1),
  vtObjectId: z.string().optional(),
  waitForCompletion: z.boolean().optional(),
});

/** Optional override key — nullish so GET_VT_QUOTAS may omit data entirely. */
export const apiKeyPayloadSchema = z
  .object({
    apiKey: z.string().max(512).optional(),
  })
  .nullish();

export const testIntegrationConnectionPayloadSchema = z.object({
  integrationId: z.string().min(1),
  apiKey: z.string().max(512).optional(),
});

export const saveApiKeyPayloadSchema = z.object({
  integrationId: z.enum(VAULT_INTEGRATION_IDS),
  apiKey: z.string().min(1).max(512),
});

export const clearApiKeyPayloadSchema = z.object({
  integrationId: z.enum(VAULT_INTEGRATION_IDS),
});

export const hasApiKeyPayloadSchema = z.object({
  integrationId: z.enum(VAULT_INTEGRATION_IDS),
});

export const runIntegrationLookupPayloadSchema = z.object({
  integrationId: z.enum(INTEGRATION_IDS),
  ioc: z.string().min(1),
  iocKind: z.enum(['ip', 'domain', 'url', 'file']),
  threatLevel: z.string().optional(),
  threatLevelVt: z.string().optional(),
  stats: z.record(z.string(), z.unknown()).optional(),
  abuseipdb: z.record(z.string(), z.unknown()).optional(),
});

export const getUrlscanScreenshotPayloadSchema = z.object({
  uuid: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
});

export const submitUrlscanScanPayloadSchema = z.object({
  ioc: z.string().trim().min(1).max(2_048),
  iocKind: z.enum(['domain', 'url']),
});

export const getUrlscanScanResultPayloadSchema = z.object({
  uuid: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
});

export const applyUiModePayloadSchema = z.object({
  mode: z.enum(['popup', 'sidepanel']),
});

export const setContentPanelScalePayloadSchema = z.object({
  scale: z.number().finite().min(CONTENT_PANEL_SCALE_MIN).max(CONTENT_PANEL_SCALE_MAX),
});

export const clearScanCachePayloadSchema = z.undefined().optional();
export const runConnectionCheckPayloadSchema = z.undefined().optional();
/** The indicator on the page panel, so the same result opens; absent when only opening. */
/** `rescan` is honoured for the options page only. */
export const openUiPayloadSchema = annotationTargetSchema.extend({ rescan: z.boolean().optional() }).optional();

/** Carries no host: the page's own address is read from the sender. */
export const excludeThisSitePayloadSchema = z.undefined().optional();

export const saveAnnotationPayloadSchema = annotationTargetSchema.extend({
  tags: z.array(z.string().max(200)).max(50),
  note: z.string().max(10_000),
  /** `updatedAt` of the note the user started from (0: none). A newer one is not overwritten. */
  base: z.number().int().nonnegative().optional(),
});
export const MAX_NOTE_MARK_TARGETS = 2_000;
export const getNoteMarksPayloadSchema = z.object({
  targets: z.array(annotationTargetSchema).max(MAX_NOTE_MARK_TARGETS),
});
export const getNoteTagsPayloadSchema = z.undefined().optional();
export const listAnnotationsPayloadSchema = z.undefined().optional();
export const clearAnnotationsPayloadSchema = z.undefined().optional();
export const importAnnotationsPayloadSchema = z.object({
  /** Checked one by one, so a broken row does not reject the file. */
  rows: z.array(z.unknown()).max(MAX_IMPORT_ROWS),
  dryRun: z.boolean(),
});

/** Allowlisted extras for SET_INTEGRATION_SETTINGS (vault / INTEGRATION_* forbidden). */
const INTEGRATION_SETTINGS_EXTRAS_KEYS = ['vtScanFullUrls', 'vtBatchUseAbuse', 'vtUsername'] as const;

export const setIntegrationSettingsPayloadSchema = z.object({
  integrationId: z.enum(INTEGRATION_IDS),
  rateLimit: z
    .object({
      enabled: z.boolean(),
      intervalMs: z.number().finite().positive(),
      intervalCap: z.number().finite().positive(),
    })
    .optional(),
  enabled: z.boolean().optional(),
  extras: z
    .record(z.string(), z.unknown())
    .refine(
      (obj) => Object.keys(obj).every((k) =>
        (INTEGRATION_SETTINGS_EXTRAS_KEYS as readonly string[]).includes(k),
      ),
      { message: 'extras keys must be allowlisted' },
    )
    .optional(),
});

// ── Heimdal (vulnerability tracking) ─────────────────────────────────────────

const vulnLevelSchema = z.number().int().min(0).max(3);
const cveSchema = z.string().refine(isCve);
const vulnDaySchema = z.string().max(10);

const emptyVulnPayloadSchema = z.undefined().optional();
const vulnPrefsPayloadSchema = z.object({ enabled: z.boolean(), minLevel: vulnLevelSchema, trending: z.boolean() });
const searchVulnsPayloadSchema = z.object({ query: z.string().trim().min(1).max(MAX_VULN_QUERY) });
const getVulnPayloadSchema = z.object({ cve: cveSchema });
const getVulnLevelsPayloadSchema = z.object({ cves: z.array(cveSchema).min(1).max(MAX_VULN_LEVELS) });
const setVulnWatchedPayloadSchema = z.object({
  cve: cveSchema, on: z.boolean(), level: vulnLevelSchema, title: z.string().max(300), product: z.string().max(260),
  kev: vulnDaySchema, kevDue: vulnDaySchema,
});

export type VulnFailure = { ok: false; code: 'disabled' | 'network' | 'rateLimited' | 'server' | 'notFound' | 'watchFull' };
export type VulnStateResponse = { ok: true; state: VulnState } | VulnFailure;
export type SearchVulnsResponse = { ok: true; total: number; items: VulnBrief[] } | VulnFailure;
export type GetVulnResponse = { ok: true; vuln: VulnDetail } | VulnFailure;
export type GetVulnLevelsResponse = { ok: true; vulns: VulnBrief[] } | VulnFailure;
export type GetVulnCardResponse = { ok: true; card: VulnCard } | VulnFailure;
export type VulnActionResponse = { ok: true } | VulnFailure;

// ── Response schemas ─────────────────────────────────────────────────────────

export { contentSettingsSchema } from '@/core/schemas/content-settings';

export const getContentSettingsResponseSchema = z.object({
  ok: z.literal(true),
  settings: contentSettingsSchema,
});

export const getQueueResponseSchema = z.object({
  pending: z.number(),
});

export { newsFeedResponseSchema, feedItemSchema, toNewsFeedResponse } from '@/core/schemas/feeds';

export const historyEntrySchema = z
  .object({
    ts: z.number(),
    ioc: z.string().optional(),
    kind: z.string().optional(),
    stats: z.record(z.string(), z.unknown()).optional(),
    permalink: z.string().optional(),
    threatLevel: z.string().optional(),
    details: z.array(z.unknown()).optional(),
    reputation: z.union([z.number(), z.string()]).optional(),
    hero: z.record(z.string(), z.unknown()).optional(),
    threatContext: z.record(z.string(), z.unknown()).optional(),
    extendedThreatLabels: z.boolean().optional(),
    relationshipPreview: z.record(z.string(), z.unknown()).optional(),
    relationshipPreviewSecondary: z.record(z.string(), z.unknown()).optional(),
    mitreTechniques: z.record(z.string(), z.unknown()).optional(),
    engineBreakdown: z.record(z.string(), z.unknown()).optional(),
    abuseipdb: z.record(z.string(), z.unknown()).optional(),
    usom: z.record(z.string(), z.unknown()).optional(),
    threatLevelVt: z.string().optional(),
    threatLevelAbuse: z.string().optional(),
    threatLevelUsom: z.string().optional(),
    sandboxVerdicts: z.array(z.record(z.string(), z.unknown())).optional(),
    analysisFreshness: z.record(z.string(), z.unknown()).optional(),
    vtObjectId: z.string().optional(),
    vtUnavailable: z.boolean().optional(),
    customVerdict: z.record(z.string(), z.unknown()).optional(),
    presentation: z
      .object({
        ioc: z.string().optional(),
        iocKind: z.string().optional(),
        ok: z.boolean().optional(),
        // Minimal known ScanPresentationCardView shape; passthrough tolerates signals/detail/etc.
        cards: z
          .array(
            z
              .object({
                id: z.string(),
                status: z.string().optional(),
              })
              .passthrough(),
          )
          .optional(),
        aggregateThreat: z.string().optional(),
        error: z.string().optional(),
        errorKey: z.string().optional(),
        errorVars: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

export const historyResponseSchema = z.object({
  entries: z.array(historyEntrySchema),
});

export const okResponseSchema = z.object({
  ok: z.literal(true),
});

export { getVtQuotasResponseSchema, vtQuotaBucketSchema } from '@/core/schemas/vt-quota';

export const vtReanalyzeResponseSchema = z.object({
  ok: z.boolean(),
  iocKind: z.string().optional(),
  ioc: z.string().optional(),
  vtObjectId: z.string().optional(),
  analysisId: z.string().optional(),
  poll: z.record(z.string(), z.unknown()).optional(),
  /** Wire ScanRunResult (presentation-based; SW-internal scanResult stripped). */
  scan: scanPortResultBodySchema.optional(),
  errorKey: z.string().optional(),
  errorVars: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  error: z.string().optional(),
});

export const testConnectionResponseSchema = z.object({
  ok: z.boolean(),
  username: z.string().optional(),
  /** VirusTotal: the key works, but the user name from Options was not confirmed as its owner. */
  usernameUnverified: z.boolean().optional(),
  error: z.string().optional(),
  detail: z.string().optional(),
  /** Prefer over detail-as-MessageKey for Options i18n lookup. */
  errorKey: z.string().optional(),
});

export const hasApiKeyResponseSchema = z.object({
  ok: z.literal(true),
  hasKey: z.boolean(),
  /** TTL wipe olduysa true (ADR: key wipe olduğunda UI "expired" gösterebilir). */
  expired: z.boolean().optional(),
  /** When a saved key will be deleted (ms). Never the key itself. */
  expiresAt: z.number().optional(),
});

export const runIntegrationLookupResponseSchema = z.object({
  ok: z.boolean(),
  integrationId: z.string().optional(),
  status: z.string().optional(),
  /** PeerLookupData envelope: `{ signals?, detail }` */
  data: z.unknown().optional(),
  error: z.string().optional(),
  errorKey: z.string().optional(),
  errorVars: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});

export const getUrlscanScreenshotResponseSchema = z.union([
  z.object({
    ok: z.literal(true),
    dataUrl: z.string().startsWith('data:image/').max(3_000_000),
    mimeType: z.enum(['image/png', 'image/jpeg']),
    size: z.number().int().nonnegative().max(2 * 1024 * 1024),
  }),
  z.object({
    ok: z.literal(false),
    errorKey: z.string().min(1).max(100),
  }),
]);

const urlscanActionErrorResponseSchema = z.object({
  ok: z.literal(false),
  errorKey: z.string().min(1).max(100),
  errorVars: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});

export const submitUrlscanScanResponseSchema = z.union([
  z.object({
    ok: z.literal(true),
    uuid: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
    resultUrl: z.string().url().max(512),
    submittedUrl: z.string().url().max(2_048),
    visibility: z.enum(['public', 'unlisted', 'private']),
    reused: z.boolean(),
  }),
  urlscanActionErrorResponseSchema,
]);

export const getUrlscanScanResultResponseSchema = z.union([
  z.object({ ok: z.literal(true), status: z.literal('pending') }),
  z.object({
    ok: z.literal(true),
    status: z.literal('complete'),
    result: z.record(z.string(), z.unknown()),
  }),
  urlscanActionErrorResponseSchema,
]);

export const applyUiModeResponseSchema = z.object({
  ok: z.literal(true),
  mode: z.enum(['popup', 'sidepanel']),
});

export const openUiResponseSchema = z.object({
  ok: z.boolean(),
  mode: z.enum(['popup', 'sidepanel']).optional(),
  error: z.string().optional(),
});

export const unauthorizedResponseSchema = z.object({
  ok: z.literal(false),
  error: z.string(),
});

// ── Inferred payload / response types ────────────────────────────────────────

export type GetContentSettingsPayload = z.infer<typeof getContentSettingsPayloadSchema>;
export type GetQueuePayload = z.infer<typeof getQueuePayloadSchema>;
export type GetNewsPayload = z.infer<typeof getNewsPayloadSchema>;
export type AutoRefreshPayload = z.infer<typeof autoRefreshPayloadSchema>;
export type GetRecentHistoryPayload = z.infer<typeof getRecentHistoryPayloadSchema>;
export type GetBatchHistoryPayload = z.infer<typeof getBatchHistoryPayloadSchema>;
export type SaveBatchHistoryPayload = z.infer<typeof saveBatchHistoryPayloadSchema>;
export type ClearHistorySectionPayload = z.infer<typeof clearHistorySectionPayloadSchema>;
export type VtReanalyzePayload = z.infer<typeof vtReanalyzePayloadSchema>;
export type ApiKeyPayload = z.infer<typeof apiKeyPayloadSchema>;
export type TestIntegrationConnectionPayload = z.infer<typeof testIntegrationConnectionPayloadSchema>;
export type SaveApiKeyPayload = z.infer<typeof saveApiKeyPayloadSchema>;
export type ClearApiKeyPayload = z.infer<typeof clearApiKeyPayloadSchema>;
export type HasApiKeyPayload = z.infer<typeof hasApiKeyPayloadSchema>;
export type RunIntegrationLookupPayload = z.infer<typeof runIntegrationLookupPayloadSchema>;
export type GetUrlscanScreenshotPayload = z.infer<typeof getUrlscanScreenshotPayloadSchema>;
export type SubmitUrlscanScanPayload = z.infer<typeof submitUrlscanScanPayloadSchema>;
export type GetUrlscanScanResultPayload = z.infer<typeof getUrlscanScanResultPayloadSchema>;
export type ApplyUiModePayload = z.infer<typeof applyUiModePayloadSchema>;
export type SetContentPanelScalePayload = z.infer<typeof setContentPanelScalePayloadSchema>;

export type ContentSettings = z.infer<typeof contentSettingsSchema>;
export type GetContentSettingsResponse = z.infer<typeof getContentSettingsResponseSchema>;
export type GetQueueResponse = z.infer<typeof getQueueResponseSchema>;
export type NewsFeedResponse = z.infer<typeof newsFeedResponseSchema>;
export type HistoryResponse = z.infer<typeof historyResponseSchema>;
export type OkResponse = z.infer<typeof okResponseSchema>;
export type SetIntegrationSettingsPayload = z.infer<typeof setIntegrationSettingsPayloadSchema>;
export type GetVtQuotasResponse = z.infer<typeof getVtQuotasResponseSchema>;
export type VtReanalyzeResponse = z.infer<typeof vtReanalyzeResponseSchema>;
export type TestConnectionResponse = z.infer<typeof testConnectionResponseSchema>;
export type HasApiKeyResponse = z.infer<typeof hasApiKeyResponseSchema>;
export type RunIntegrationLookupResponse = z.infer<typeof runIntegrationLookupResponseSchema>;
export type GetUrlscanScreenshotResponse = z.infer<typeof getUrlscanScreenshotResponseSchema>;
export type SubmitUrlscanScanResponse = z.infer<typeof submitUrlscanScanResponseSchema>;
export type GetUrlscanScanResultResponse = z.infer<typeof getUrlscanScanResultResponseSchema>;
export type ApplyUiModeResponse = z.infer<typeof applyUiModeResponseSchema>;
export type OpenUiResponse = z.infer<typeof openUiResponseSchema>;
export type UnauthorizedResponse = z.infer<typeof unauthorizedResponseSchema>;

export type OpenUiPayload = z.infer<typeof openUiPayloadSchema>;
export type AnnotationTargetPayload = z.infer<typeof annotationTargetSchema>;
export type GetNoteMarksPayload = z.infer<typeof getNoteMarksPayloadSchema>;
export type SaveAnnotationPayload = z.infer<typeof saveAnnotationPayloadSchema>;
export type ImportAnnotationsPayload = z.infer<typeof importAnnotationsPayloadSchema>;
export type GetAnnotationResponse = { ok: true; annotation: Annotation | null };
export type SaveAnnotationResponse =
  | GetAnnotationResponse
  | { ok: false; errorKey: 'errorNotesFull' }
  /** Changed elsewhere since `base`; `annotation` is the note as it is now. */
  | { ok: false; errorKey: 'errorNoteChanged'; annotation: Annotation };
/** Per target, in order: null without a note, else its first tag ('' when it has none). */
export type GetNoteMarksResponse = { ok: true; marks: Array<string | null> };
export type GetNoteTagsResponse = { ok: true; tags: string[] };
export type ListAnnotationsResponse = { ok: true; annotations: Annotation[] };
export type RunConnectionCheckResponse = { ok: true; probes: ConnectionProbe[]; stats: NetworkStats };
export type ImportAnnotationsResponse = { ok: true; summary: AnnotationImportSummary };

/** MESSAGE_CONTEXT_MATRIX ile korunan tüm background mesaj tipleri. */
export type BackgroundMessageType = keyof ProtocolMap;

// ── Protocol map ─────────────────────────────────────────────────────────────

export interface ProtocolMap {
  GET_CONTENT_SETTINGS(): GetContentSettingsResponse;
  GET_QUEUE(): GetQueueResponse;
  GET_NEWS(): NewsFeedResponse;
  REFRESH_NEWS(data?: AutoRefreshPayload): NewsFeedResponse;
  GET_RECENT_HISTORY(): HistoryResponse;
  GET_BATCH_HISTORY(): HistoryResponse;
  SAVE_BATCH_HISTORY(data: SaveBatchHistoryPayload): OkResponse;
  CLEAR_HISTORY_SECTION(data?: ClearHistorySectionPayload): OkResponse;
  VT_REANALYZE(data: VtReanalyzePayload): VtReanalyzeResponse;
  GET_VT_QUOTAS(data?: ApiKeyPayload): GetVtQuotasResponse;
  TEST_INTEGRATION_CONNECTION(data: TestIntegrationConnectionPayload): TestConnectionResponse;
  SAVE_API_KEY(data: SaveApiKeyPayload): OkResponse;
  CLEAR_API_KEY(data: ClearApiKeyPayload): OkResponse;
  HAS_API_KEY(data: HasApiKeyPayload): HasApiKeyResponse;
  RUN_INTEGRATION_LOOKUP(data: RunIntegrationLookupPayload): RunIntegrationLookupResponse;
  GET_URLSCAN_SCREENSHOT(data: GetUrlscanScreenshotPayload): GetUrlscanScreenshotResponse;
  SUBMIT_URLSCAN_SCAN(data: SubmitUrlscanScanPayload): SubmitUrlscanScanResponse;
  GET_URLSCAN_SCAN_RESULT(data: GetUrlscanScanResultPayload): GetUrlscanScanResultResponse;
  APPLY_UI_MODE(data: ApplyUiModePayload): ApplyUiModeResponse;
  SET_CONTENT_PANEL_SCALE(data: SetContentPanelScalePayload): OkResponse;
  CLEAR_SCAN_CACHE(): OkResponse;
  RUN_CONNECTION_CHECK(): RunConnectionCheckResponse;
  SET_INTEGRATION_SETTINGS(data: SetIntegrationSettingsPayload): OkResponse;
  OPEN_UI(data?: OpenUiPayload): OpenUiResponse;
  EXCLUDE_THIS_SITE(): { ok: boolean };
  GET_ANNOTATION(data: AnnotationTargetPayload): GetAnnotationResponse;
  SAVE_ANNOTATION(data: SaveAnnotationPayload): SaveAnnotationResponse;
  GET_NOTE_MARKS(data: GetNoteMarksPayload): GetNoteMarksResponse;
  GET_NOTE_TAGS(): GetNoteTagsResponse;
  DELETE_ANNOTATION(data: AnnotationTargetPayload): OkResponse;
  LIST_ANNOTATIONS(): ListAnnotationsResponse;
  CLEAR_ANNOTATIONS(): OkResponse;
  IMPORT_ANNOTATIONS(data: ImportAnnotationsPayload): ImportAnnotationsResponse;
  GET_VULN_STATE(): VulnStateResponse;
  SET_VULN_PREFS(data: z.infer<typeof vulnPrefsPayloadSchema>): VulnStateResponse;
  SEARCH_VULNS(data: z.infer<typeof searchVulnsPayloadSchema>): SearchVulnsResponse;
  GET_VULN(data: z.infer<typeof getVulnPayloadSchema>): GetVulnResponse;
  GET_VULN_LEVELS(data: z.infer<typeof getVulnLevelsPayloadSchema>): GetVulnLevelsResponse;
  GET_VULN_CARD(data: z.infer<typeof getVulnPayloadSchema>): GetVulnCardResponse;
  OPEN_VULN(data: z.infer<typeof getVulnPayloadSchema>): VulnActionResponse;
  MARK_VULNS_READ(): VulnActionResponse;
  SET_VULN_WATCHED(data: z.infer<typeof setVulnWatchedPayloadSchema>): VulnActionResponse;
  TEST_VULN_PUSH(): VulnActionResponse;
}

export const { sendMessage, onMessage } = defineExtensionMessaging<ProtocolMap>();

/** Her background mesaj tipinin Zod payload şeması. */
export const payloadSchemas = {
  GET_CONTENT_SETTINGS: getContentSettingsPayloadSchema,
  GET_QUEUE: getQueuePayloadSchema,
  GET_NEWS: getNewsPayloadSchema,
  REFRESH_NEWS: autoRefreshPayloadSchema,
  GET_RECENT_HISTORY: getRecentHistoryPayloadSchema,
  GET_BATCH_HISTORY: getBatchHistoryPayloadSchema,
  SAVE_BATCH_HISTORY: saveBatchHistoryPayloadSchema,
  CLEAR_HISTORY_SECTION: clearHistorySectionPayloadSchema,
  VT_REANALYZE: vtReanalyzePayloadSchema,
  GET_VT_QUOTAS: apiKeyPayloadSchema,
  TEST_INTEGRATION_CONNECTION: testIntegrationConnectionPayloadSchema,
  SAVE_API_KEY: saveApiKeyPayloadSchema,
  CLEAR_API_KEY: clearApiKeyPayloadSchema,
  HAS_API_KEY: hasApiKeyPayloadSchema,
  RUN_INTEGRATION_LOOKUP: runIntegrationLookupPayloadSchema,
  GET_URLSCAN_SCREENSHOT: getUrlscanScreenshotPayloadSchema,
  SUBMIT_URLSCAN_SCAN: submitUrlscanScanPayloadSchema,
  GET_URLSCAN_SCAN_RESULT: getUrlscanScanResultPayloadSchema,
  APPLY_UI_MODE: applyUiModePayloadSchema,
  SET_CONTENT_PANEL_SCALE: setContentPanelScalePayloadSchema,
  CLEAR_SCAN_CACHE: clearScanCachePayloadSchema,
  RUN_CONNECTION_CHECK: runConnectionCheckPayloadSchema,
  SET_INTEGRATION_SETTINGS: setIntegrationSettingsPayloadSchema,
  OPEN_UI: openUiPayloadSchema,
  EXCLUDE_THIS_SITE: excludeThisSitePayloadSchema,
  GET_ANNOTATION: annotationTargetSchema,
  SAVE_ANNOTATION: saveAnnotationPayloadSchema,
  GET_NOTE_MARKS: getNoteMarksPayloadSchema,
  GET_NOTE_TAGS: getNoteTagsPayloadSchema,
  DELETE_ANNOTATION: annotationTargetSchema,
  LIST_ANNOTATIONS: listAnnotationsPayloadSchema,
  CLEAR_ANNOTATIONS: clearAnnotationsPayloadSchema,
  IMPORT_ANNOTATIONS: importAnnotationsPayloadSchema,
  GET_VULN_STATE: emptyVulnPayloadSchema,
  SET_VULN_PREFS: vulnPrefsPayloadSchema,
  SEARCH_VULNS: searchVulnsPayloadSchema,
  GET_VULN: getVulnPayloadSchema,
  GET_VULN_LEVELS: getVulnLevelsPayloadSchema,
  GET_VULN_CARD: getVulnPayloadSchema,
  OPEN_VULN: getVulnPayloadSchema,
  MARK_VULNS_READ: emptyVulnPayloadSchema,
  SET_VULN_WATCHED: setVulnWatchedPayloadSchema,
  TEST_VULN_PUSH: emptyVulnPayloadSchema,
} as const satisfies Record<BackgroundMessageType, z.ZodTypeAny>;

/** Gelen mesaj verisini ilgili payload şemasıyla doğrular; uyuşmazlıkta hata fırlatır. */
export function parseMessagePayload<T extends BackgroundMessageType>(
  type: T,
  data: unknown,
): z.infer<(typeof payloadSchemas)[T]> {
  return payloadSchemas[type].parse(data) as z.infer<(typeof payloadSchemas)[T]>;
}
