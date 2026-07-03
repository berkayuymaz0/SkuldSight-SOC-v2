// Tek IoC tarama sonucunun (VT istatistikleri, tehdit seviyesi, Abuse zenginleştirmesi) Zod şeması.

import { z } from 'zod';

import { abuseEnrichmentSchema } from '@/core/schemas/abuse-response';

export const threatLevelSchema = z.enum(['clean', 'suspicious', 'malicious', 'unknown']);

export const verdictSchema = z.object({
  score: z.number(),
  level: threatLevelSchema,
  reasons: z.array(z.string()),
});

export const vtStatsSchema = z.object({
  malicious: z.number(),
  suspicious: z.number(),
  undetected: z.number(),
  harmless: z.number(),
  timeout: z.number().optional(),
  failure: z.number().optional(),
  confirmedTimeout: z.number().optional(),
  typeUnsupported: z.number().optional(),
});

export const usomLookupSchema = z
  .object({
    ok: z.boolean(),
    applicable: z.boolean().optional(),
    listed: z.boolean().optional(),
    totalCount: z.number().optional(),
    criticality: z.number().nullable().optional(),
    error: z.string().optional(),
  })
  .passthrough();

export const scanResultSchema = z.object({
  ok: z.boolean(),
  ioc: z.string(),
  iocKind: z.enum(['ip', 'domain', 'url', 'file', 'unknown']),
  threatLevel: threatLevelSchema.optional(),
  threatLevelVt: threatLevelSchema.optional(),
  threatLevelAbuse: threatLevelSchema.optional(),
  threatLevelUsom: threatLevelSchema.optional(),
  stats: vtStatsSchema.optional(),
  permalink: z.string().optional(),
  reputation: z.number().nullable().optional(),
  customVerdict: verdictSchema.optional(),
  abuseipdb: abuseEnrichmentSchema.optional(),
  usom: usomLookupSchema.optional(),
  errorKey: z.string().optional(),
  errorVars: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  error: z.string().optional(),
});

export type ScanResult = z.infer<typeof scanResultSchema>;
export type Verdict = z.infer<typeof verdictSchema>;
export type ThreatLevel = z.infer<typeof threatLevelSchema>;
export type VtStats = z.infer<typeof vtStatsSchema>;

export const enrichUsomForIocPayloadSchema = z.object({
  ioc: z.string().min(1),
  iocKind: z.enum(['ip', 'domain', 'url']),
  threatLevel: threatLevelSchema.optional(),
  threatLevelVt: threatLevelSchema.optional(),
  stats: vtStatsSchema.optional(),
  abuseipdb: abuseEnrichmentSchema.optional(),
});

export const enrichUsomResponseSchema = z.object({
  ok: z.boolean(),
  usom: usomLookupSchema.optional(),
  threatLevel: threatLevelSchema.optional(),
  threatLevelUsom: threatLevelSchema.optional(),
  threatLevelVt: threatLevelSchema.optional(),
  customVerdict: verdictSchema.optional(),
  error: z.string().optional(),
});

export type EnrichUsomForIocPayload = z.infer<typeof enrichUsomForIocPayloadSchema>;
export type EnrichUsomResponse = z.infer<typeof enrichUsomResponseSchema>;
