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

/** BATCH_LINE — envelope mirrors SCAN_RESULT (`result` nested; line meta at top level). */
const batchLineEnvelopeSchema = z.object({
  type: z.literal('BATCH_LINE'),
  index: z.number().int().nonnegative(),
  total: z.number().optional(),
  status: z.string().optional(),
  raw: z.string().optional(),
  line: z.string().optional(),
  result: scanPortResultBodySchema.optional(),
});

/** Fold legacy flat `ok`/`ioc` into nested `result` (old SW / fixtures). */
export const batchLineMessageSchema = z.preprocess((raw) => {
  if (!raw || typeof raw !== 'object') {
    return raw;
  }
  const m = raw as Record<string, unknown>;
  if (m.result != null && typeof m.result === 'object') {
    return raw;
  }
  if (!('ok' in m) && !('ioc' in m) && !('errorKey' in m)) {
    return raw;
  }
  const {
    ok,
    ioc,
    iocKind,
    error,
    errorKey,
    threatLevel,
    presentation,
    peerSlots,
    pendingPeers,
    asyncPeersPending,
    ...rest
  } = m;
  return {
    ...rest,
    result: {
      ...(typeof ok === 'boolean' ? { ok } : {}),
      ...(typeof ioc === 'string' ? { ioc } : {}),
      ...(typeof iocKind === 'string' ? { iocKind } : {}),
      ...(typeof error === 'string' ? { error } : {}),
      ...(typeof errorKey === 'string' ? { errorKey } : {}),
      ...(typeof threatLevel === 'string' ? { threatLevel } : {}),
      ...(presentation != null ? { presentation } : {}),
      ...(peerSlots != null ? { peerSlots } : {}),
      ...(pendingPeers != null ? { pendingPeers } : {}),
      ...(asyncPeersPending != null ? { asyncPeersPending } : {}),
    },
  };
}, batchLineEnvelopeSchema);

export const batchDoneMessageSchema = z.object({
  type: z.literal('BATCH_DONE'),
  /** Set when the run ended before its last line: VirusTotal takes no more requests. */
  stopped: z.literal('vtQuota').optional(),
});

/**
 * The run is alive but has no new line. Sent regularly, so that the service worker is not shut
 * down and the popup can tell a slow line from a dead one.
 */
export const batchWaitMessageSchema = z.object({
  type: z.literal('BATCH_WAIT'),
  /** Epoch ms; set while the run pauses for VirusTotal's request limit. */
  resumeAt: z.number().optional(),
});

export const batchErrorMessageSchema = z.object({
  type: z.literal('BATCH_ERROR'),
  error: z.string().optional(),
  errorKey: z.string().optional(),
  errorVars: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});

export type BatchLineMessage = z.infer<typeof batchLineMessageSchema>;
export type BatchDoneMessage = z.infer<typeof batchDoneMessageSchema>;
export type BatchWaitMessage = z.infer<typeof batchWaitMessageSchema>;
export type BatchErrorMessage = z.infer<typeof batchErrorMessageSchema>;

export function safeParseBatchPortMessage(raw: unknown): {
  success: true;
  data: BatchLineMessage | BatchWaitMessage | BatchDoneMessage | BatchErrorMessage;
} | { success: false } {
  const line = batchLineMessageSchema.safeParse(raw);
  if (line.success) {
    return { success: true, data: line.data };
  }
  const wait = batchWaitMessageSchema.safeParse(raw);
  if (wait.success) {
    return { success: true, data: wait.data };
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
