// Persist edilen copy-summary v2 config Zod şeması.

import { z } from 'zod';

export const copySummaryConfigSchema = z.object({
  version: z.literal(2),
  activeProfile: z.enum(['triage', 'report']),
  profiles: z.object({
    triage: z.record(z.string(), z.boolean()),
    report: z.record(z.string(), z.boolean()),
  }),
});

export type CopySummaryConfigV2 = z.infer<typeof copySummaryConfigSchema>;
