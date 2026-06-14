// VirusTotal API kota bilgisinin (günlük/aylık) Zod şeması.

import { z } from 'zod';

export const vtQuotaBucketSchema = z.object({
  allowed: z.number().optional(),
  used: z.number().optional(),
  remaining: z.number().optional(),
});

export const getVtQuotasResponseSchema = z.object({
  ok: z.boolean(),
  daily: vtQuotaBucketSchema.optional(),
  monthly: vtQuotaBucketSchema.optional(),
  fetchedAt: z.number().optional(),
  error: z.string().optional(),
  detail: z.string().optional(),
});

export type VtQuotaBucket = z.infer<typeof vtQuotaBucketSchema>;
export type GetVtQuotasResponse = z.infer<typeof getVtQuotasResponseSchema>;
