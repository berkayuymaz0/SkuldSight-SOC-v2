// CSV toplu tarama özetinin (sayılar, IoC türü dağılımı) Zod şemaları.

import { z } from 'zod';

export const batchSummaryCountsSchema = z.object({
  malicious: z.number().optional(),
  suspicious: z.number().optional(),
  clean: z.number().optional(),
  unknown: z.number().optional(),
  error: z.number().optional(),
  empty: z.number().optional(),
});

export const batchSummaryByKindSchema = z.object({
  ip: z.number().optional(),
  domain: z.number().optional(),
  url: z.number().optional(),
  file: z.number().optional(),
});

export const batchSummarySchema = z
  .object({
    id: z.string(),
    ts: z.number(),
    fileName: z.string().optional(),
    total: z.number().optional(),
    planned: z.number().optional(),
    counts: batchSummaryCountsSchema.optional(),
    byKind: batchSummaryByKindSchema.optional(),
  })
  .passthrough();

export type BatchSummaryCounts = z.infer<typeof batchSummaryCountsSchema>;
export type BatchSummaryByKind = z.infer<typeof batchSummaryByKindSchema>;
export type BatchSummary = z.infer<typeof batchSummarySchema>;
