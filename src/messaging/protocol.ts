// Extension bileşenleri arası mesaj tiplerini, Zod şemalarını ve sendMessage/onMessage API'sini tanımlar.
// Background handler'ların beklediği payload ve response sözleşmesi burada merkezileştirilir.

import { defineExtensionMessaging } from '@webext-core/messaging';
import { z } from 'zod';

import {
  batchSummarySchema,
  contentSettingsSchema,
  enrichAbuseResponseSchema,
  enrichUsomForIocPayloadSchema,
  enrichUsomResponseSchema,
  getVtQuotasResponseSchema,
  newsFeedResponseSchema,
  scanResultSchema,
  usomAddressSearchPayloadSchema,
  usomAddressSearchResponseSchema,
  usomFeedResponseSchema,
} from '@/core/schemas';
import { usomItemSchema } from '@/core/schemas/feeds';

/** GET_CONTENT_SETTINGS ve content broadcast ile paylaşılan storage anahtarları. */
export const CONTENT_SETTINGS_KEYS = [
  'vtUiLang',
  'vtDomainBadgeBlacklist',
  'vtDomainBadgeWhitelist',
  'vtContentIocListMode',
  'vtPopupTheme',
  'vtContentIocBadges',
  'vtContentIocKinds',
  'vtContentIocDensity',
  'vtContentIocChip',
  'vtCopySummaryFields',
] as const;

export type ContentSettingsKey = (typeof CONTENT_SETTINGS_KEYS)[number];

// ── Payload schemas ──────────────────────────────────────────────────────────

export const getContentSettingsPayloadSchema = z.undefined().optional();
export const getQueuePayloadSchema = z.undefined().optional();
export const getNewsPayloadSchema = z.undefined().optional();

export const autoRefreshPayloadSchema = z
  .object({
    autoRefresh: z.boolean().optional(),
  })
  .optional();

export const getUsomPayloadSchema = z.undefined().optional();

export const getUsomDetailPayloadSchema = z.object({
  id: z.number().optional(),
  slug: z.string().optional(),
});

export const searchUsomAddressesPayloadSchema = usomAddressSearchPayloadSchema;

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

export const apiKeyPayloadSchema = z.object({
  apiKey: z.string().optional(),
});

export const enrichAbuseForIpPayloadSchema = z.object({
  ip: z.string().min(1),
  threatLevelVt: z.string().optional(),
});

export const applyUiModePayloadSchema = z.object({
  mode: z.enum(['popup', 'sidepanel']),
});

export const clearScanCachePayloadSchema = z.undefined().optional();

// ── Response schemas ─────────────────────────────────────────────────────────

export { contentSettingsSchema } from '@/core/schemas/content-settings';

export const getContentSettingsResponseSchema = z.object({
  ok: z.literal(true),
  settings: contentSettingsSchema,
});

export const getQueueResponseSchema = z.object({
  pending: z.number(),
});

export { newsFeedResponseSchema, usomFeedResponseSchema, usomItemSchema, feedItemSchema, usomAddressSearchResponseSchema } from '@/core/schemas/feeds';

export const getUsomDetailResponseSchema = z.object({
  ok: z.boolean(),
  item: usomItemSchema.optional(),
  source: z.string().optional(),
  error: z.string().optional(),
});

export const searchUsomAddressesResponseSchema = usomAddressSearchResponseSchema;

export const historyEntrySchema = z.record(z.string(), z.unknown());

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
  scan: scanResultSchema.optional(),
  errorKey: z.string().optional(),
  errorVars: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  error: z.string().optional(),
});

export { enrichAbuseResponseSchema } from '@/core/schemas/abuse-response';
export {
  enrichUsomForIocPayloadSchema,
  enrichUsomResponseSchema,
} from '@/core/schemas/scan-result';

export const testConnectionResponseSchema = z.object({
  ok: z.boolean(),
  username: z.string().optional(),
  error: z.string().optional(),
  detail: z.string().optional(),
});

export const applyUiModeResponseSchema = z.object({
  ok: z.literal(true),
  mode: z.enum(['popup', 'sidepanel']),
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
export type GetUsomPayload = z.infer<typeof getUsomPayloadSchema>;
export type GetUsomDetailPayload = z.infer<typeof getUsomDetailPayloadSchema>;
export type SearchUsomAddressesPayload = z.infer<typeof searchUsomAddressesPayloadSchema>;
export type GetRecentHistoryPayload = z.infer<typeof getRecentHistoryPayloadSchema>;
export type GetBatchHistoryPayload = z.infer<typeof getBatchHistoryPayloadSchema>;
export type SaveBatchHistoryPayload = z.infer<typeof saveBatchHistoryPayloadSchema>;
export type ClearHistorySectionPayload = z.infer<typeof clearHistorySectionPayloadSchema>;
export type VtReanalyzePayload = z.infer<typeof vtReanalyzePayloadSchema>;
export type ApiKeyPayload = z.infer<typeof apiKeyPayloadSchema>;
export type EnrichAbuseForIpPayload = z.infer<typeof enrichAbuseForIpPayloadSchema>;
export type EnrichUsomForIocPayload = z.infer<typeof enrichUsomForIocPayloadSchema>;
export type ApplyUiModePayload = z.infer<typeof applyUiModePayloadSchema>;

export type ContentSettings = z.infer<typeof contentSettingsSchema>;
export type GetContentSettingsResponse = z.infer<typeof getContentSettingsResponseSchema>;
export type GetQueueResponse = z.infer<typeof getQueueResponseSchema>;
export type NewsFeedResponse = z.infer<typeof newsFeedResponseSchema>;
export type UsomFeedResponse = z.infer<typeof usomFeedResponseSchema>;
export type GetUsomDetailResponse = z.infer<typeof getUsomDetailResponseSchema>;
export type UsomAddressSearchResponse = z.infer<typeof usomAddressSearchResponseSchema>;
export type HistoryResponse = z.infer<typeof historyResponseSchema>;
export type OkResponse = z.infer<typeof okResponseSchema>;
export type GetVtQuotasResponse = z.infer<typeof getVtQuotasResponseSchema>;
export type VtReanalyzeResponse = z.infer<typeof vtReanalyzeResponseSchema>;
export type EnrichAbuseResponse = z.infer<typeof enrichAbuseResponseSchema>;
export type EnrichUsomResponse = z.infer<typeof enrichUsomResponseSchema>;
export type TestConnectionResponse = z.infer<typeof testConnectionResponseSchema>;
export type ApplyUiModeResponse = z.infer<typeof applyUiModeResponseSchema>;
export type UnauthorizedResponse = z.infer<typeof unauthorizedResponseSchema>;

/** MESSAGE_CONTEXT_MATRIX ile korunan tüm background mesaj tipleri. */
export type BackgroundMessageType = keyof ProtocolMap;

// ── Protocol map ─────────────────────────────────────────────────────────────

export interface ProtocolMap {
  GET_CONTENT_SETTINGS(): GetContentSettingsResponse;
  GET_QUEUE(): GetQueueResponse;
  GET_NEWS(): NewsFeedResponse;
  REFRESH_NEWS(data?: AutoRefreshPayload): NewsFeedResponse;
  GET_USOM(): UsomFeedResponse;
  REFRESH_USOM(data?: AutoRefreshPayload): UsomFeedResponse;
  GET_USOM_DETAIL(data: GetUsomDetailPayload): GetUsomDetailResponse;
  SEARCH_USOM_ADDRESSES(data?: SearchUsomAddressesPayload): UsomAddressSearchResponse;
  GET_RECENT_HISTORY(): HistoryResponse;
  GET_BATCH_HISTORY(): HistoryResponse;
  SAVE_BATCH_HISTORY(data: SaveBatchHistoryPayload): OkResponse;
  CLEAR_HISTORY_SECTION(data?: ClearHistorySectionPayload): OkResponse;
  VT_REANALYZE(data: VtReanalyzePayload): VtReanalyzeResponse;
  GET_VT_QUOTAS(data?: ApiKeyPayload): GetVtQuotasResponse;
  ENRICH_ABUSE_FOR_IP(data: EnrichAbuseForIpPayload): EnrichAbuseResponse;
  ENRICH_USOM_FOR_IOC(data: EnrichUsomForIocPayload): EnrichUsomResponse;
  TEST_VT_CONNECTION(data?: ApiKeyPayload): TestConnectionResponse;
  TEST_ABUSE_CONNECTION(data?: ApiKeyPayload): TestConnectionResponse;
  APPLY_UI_MODE(data: ApplyUiModePayload): ApplyUiModeResponse;
  CLEAR_SCAN_CACHE(): OkResponse;
}

export const { sendMessage, onMessage } = defineExtensionMessaging<ProtocolMap>();

/** Her background mesaj tipinin Zod payload şeması. */
export const payloadSchemas = {
  GET_CONTENT_SETTINGS: getContentSettingsPayloadSchema,
  GET_QUEUE: getQueuePayloadSchema,
  GET_NEWS: getNewsPayloadSchema,
  REFRESH_NEWS: autoRefreshPayloadSchema,
  GET_USOM: getUsomPayloadSchema,
  REFRESH_USOM: autoRefreshPayloadSchema,
  GET_USOM_DETAIL: getUsomDetailPayloadSchema,
  SEARCH_USOM_ADDRESSES: searchUsomAddressesPayloadSchema,
  GET_RECENT_HISTORY: getRecentHistoryPayloadSchema,
  GET_BATCH_HISTORY: getBatchHistoryPayloadSchema,
  SAVE_BATCH_HISTORY: saveBatchHistoryPayloadSchema,
  CLEAR_HISTORY_SECTION: clearHistorySectionPayloadSchema,
  VT_REANALYZE: vtReanalyzePayloadSchema,
  GET_VT_QUOTAS: apiKeyPayloadSchema,
  ENRICH_ABUSE_FOR_IP: enrichAbuseForIpPayloadSchema,
  ENRICH_USOM_FOR_IOC: enrichUsomForIocPayloadSchema,
  TEST_VT_CONNECTION: apiKeyPayloadSchema,
  TEST_ABUSE_CONNECTION: apiKeyPayloadSchema,
  APPLY_UI_MODE: applyUiModePayloadSchema,
  CLEAR_SCAN_CACHE: clearScanCachePayloadSchema,
} as const satisfies Record<BackgroundMessageType, z.ZodTypeAny>;

/** Gelen mesaj verisini ilgili payload şemasıyla doğrular; uyuşmazlıkta hata fırlatır. */
export function parseMessagePayload<T extends BackgroundMessageType>(
  type: T,
  data: unknown,
): z.infer<(typeof payloadSchemas)[T]> {
  return payloadSchemas[type].parse(data) as z.infer<(typeof payloadSchemas)[T]>;
}
