// Chrome-free SCAN_RESULT port wire Zod — shared/port-session + messaging re-export.

import { z } from 'zod';

/** Wire phase; legacy `sync` → `partial`. */
export const scanPortPhaseSchema = z
  .enum(['partial', 'final', 'sync'])
  .transform((phase): 'partial' | 'final' => (phase === 'sync' ? 'partial' : phase));

export type ScanPortPhase = 'partial' | 'final';

/** Peer id tokens on the wire — non-empty, bounded (catalog ids are short). */
const pendingPeerIdSchema = z.string().min(1).max(64);

/** SCAN_RESULT.result — geniş scan payload; envelope doğrulanır. */
export const scanPortResultBodySchema = z
  .object({
    ok: z.boolean().optional(),
    pendingPeers: z.array(pendingPeerIdSchema).optional(),
    asyncPeersPending: z.boolean().optional(),
    asyncPeersFailed: z.boolean().optional(),
    persistError: z.boolean().optional(),
    error: z.string().optional(),
    errorKey: z.string().optional(),
    errorVars: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
    presentation: z
      .object({
        cards: z
          .array(
            z
              .object({
                id: z.string(),
                status: z.string().optional(),
                errorKey: z.string().optional(),
              })
              .passthrough(),
          )
          .optional(),
      })
      .passthrough()
      .optional(),
    peerSlots: z
      .record(
        z.string(),
        z
          .object({
            status: z.string().optional(),
            error: z.string().optional(),
            errorKey: z.string().optional(),
            errorVars: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
          })
          .passthrough(),
      )
      .optional(),
  })
  .passthrough();

export const scanResultMessageSchema = z.object({
  type: z.literal('SCAN_RESULT'),
  result: scanPortResultBodySchema.optional(),
  phase: scanPortPhaseSchema.optional().default('final'),
  pendingPeers: z.array(pendingPeerIdSchema).optional(),
});

export type ScanResultMessage = z.infer<typeof scanResultMessageSchema>;

export function safeParseScanResultMessage(raw: unknown) {
  return scanResultMessageSchema.safeParse(raw);
}

export const batchLineMessageSchema = z
  .object({
    type: z.literal('BATCH_LINE'),
    index: z.number().int().nonnegative(),
    total: z.number().optional(),
    status: z.string().optional(),
    raw: z.string().optional(),
    line: z.string().optional(),
    ok: z.boolean().optional(),
    error: z.string().optional(),
    errorKey: z.string().optional(),
    errorVars: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  })
  .passthrough();

export const batchDoneMessageSchema = z.object({
  type: z.literal('BATCH_DONE'),
});

export const batchErrorMessageSchema = z.object({
  type: z.literal('BATCH_ERROR'),
  error: z.string().optional(),
  errorKey: z.string().optional(),
  errorVars: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});

export type BatchLineMessage = z.infer<typeof batchLineMessageSchema>;
export type BatchDoneMessage = z.infer<typeof batchDoneMessageSchema>;
export type BatchErrorMessage = z.infer<typeof batchErrorMessageSchema>;

export function safeParseBatchPortMessage(raw: unknown): {
  success: true;
  data: BatchLineMessage | BatchDoneMessage | BatchErrorMessage;
} | { success: false } {
  const line = batchLineMessageSchema.safeParse(raw);
  if (line.success) {
    return { success: true, data: line.data };
  }
  const done = batchDoneMessageSchema.safeParse(raw);
  if (done.success) {
    return { success: true, data: done.data };
  }
  const err = batchErrorMessageSchema.safeParse(raw);
  if (err.success) {
    return { success: true, data: err.data };
  }
  return { success: false };
}
