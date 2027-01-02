// AbuseIPDB zenginleştirme yanıtının Zod şemaları ve tipleri.

import { z } from 'zod';

export const abuseCategoryBreakdownItemSchema = z.object({
  categoryId: z.number(),
  categoryName: z.string(),
  count: z.number(),
});

export const abuseLookupSuccessSchema = z.object({
  ok: z.literal(true),
  score: z.number().nullable(),
  totalReports: z.number(),
  windowDays: z.number().optional(),
  overallDays: z.number().optional(),
  includeReports: z.boolean().optional(),
  reportsUnavailable: z.boolean().optional(),
  windowReportTotal: z.number().optional(),
  fetchedReports: z.number().optional(),
  lastReportedAt: z.string().nullable().optional(),
  countryCode: z.string().nullable().optional(),
  countryName: z.string().nullable().optional(),
  isp: z.string().nullable().optional(),
  domain: z.string().nullable().optional(),
  categoryBreakdown: z.array(abuseCategoryBreakdownItemSchema).optional(),
  abuseLink: z.string().optional(),
});

export const abuseLookupFailureSchema = z.object({
  ok: z.literal(false),
  error: z.string(),
  errorKey: z.string().optional(),
  errorVars: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  abuseStatus: z.number().nullable().optional(),
});

export const abuseNotConfiguredSchema = z.object({
  ok: z.literal(false),
  error: z.literal('not_configured'),
});

export const abuseEnrichmentSchema = z.union([
  abuseLookupSuccessSchema,
  abuseLookupFailureSchema,
  abuseNotConfiguredSchema,
]);

/** AbuseIPDB block embedded in scan payloads and RUN_INTEGRATION_LOOKUP peer detail. */
export const abuseIpPayloadSchema = abuseEnrichmentSchema;

export const enrichAbuseResponseSchema = z.object({
  ok: z.boolean(),
  abuseipdb: abuseEnrichmentSchema.optional(),
  threatLevel: z.string().optional(),
  threatLevelVt: z.string().optional(),
  threatLevelAbuse: z.string().optional(),
  error: z.string().optional(),
});

export type AbuseCategoryBreakdownItem = z.infer<typeof abuseCategoryBreakdownItemSchema>;
export type AbuseLookupSuccess = z.infer<typeof abuseLookupSuccessSchema>;
export type AbuseLookupFailure = z.infer<typeof abuseLookupFailureSchema>;
export type AbuseEnrichment = z.infer<typeof abuseEnrichmentSchema>;
export type EnrichAbuseResponse = z.infer<typeof enrichAbuseResponseSchema>;
