// Port (vt-single / vt-batch) request/response Zod sözleşmesi — sendMessage ProtocolMap'ten ayrı.

import { z } from 'zod';

import { INTEGRATION_IDS } from '@/shared/integrations/catalog';

export const MAX_MESSAGE_TYPE_LEN = 64;
export const MAX_SCAN_PAYLOAD_LEN = 4096;
export const MAX_BATCH_LINES = 250;
export const MAX_BATCH_LINE_LEN = 4096;

/** Wire phase; legacy `sync` → `partial`. */
export const scanPortPhaseSchema = z
  .enum(['partial', 'final', 'sync'])
  .transform((phase): 'partial' | 'final' => (phase === 'sync' ? 'partial' : phase));

export type ScanPortPhase = 'partial' | 'final';

const integrationIdSchema = z.enum(INTEGRATION_IDS);

/** Payload string coerced + length-capped (empty allowed). */
const scanPayloadStringSchema = z
  .unknown()
  .optional()
  .transform((v) => (v == null ? '' : String(v)))
  .refine((s) => s.length <= MAX_SCAN_PAYLOAD_LEN, {
    message: `payload exceeds ${MAX_SCAN_PAYLOAD_LEN}`,
  });

export const scanSingleRequestSchema = z.object({
  type: z.literal('SCAN_SINGLE'),
  payload: scanPayloadStringSchema,
  source: z.enum(['popup', 'content']).optional(),
  stripNoise: z.boolean().optional(),
  forceRefresh: z.boolean().optional(),
});

export const scanBatchRequestSchema = z.object({
  type: z.literal('SCAN_BATCH'),
  lines: z
    .array(
      z
        .unknown()
        .transform((v) => (v == null ? '' : String(v)))
        .refine((s) => s.length <= MAX_BATCH_LINE_LEN, {
          message: `line exceeds ${MAX_BATCH_LINE_LEN}`,
        }),
    )
    .max(MAX_BATCH_LINES),
  stripNoise: z.boolean().optional(),
  /** Preferred: BG resolves abuse skip from this preference. */
  batchUseAbuse: z.boolean().optional(),
  /** Legacy compat — must be known catalog ids when present. */
  skipIntegrationIds: z.array(integrationIdSchema).optional(),
});

/** SCAN_RESULT.result — geniş scan payload; envelope doğrulanır. */
export const scanPortResultBodySchema = z
  .object({
    ok: z.boolean().optional(),
    pendingPeers: z.array(z.string()).optional(),
    asyncPeersPending: z.boolean().optional(),
    error: z.string().optional(),
    errorKey: z.string().optional(),
  })
  .passthrough();

export const scanResultMessageSchema = z.object({
  type: z.literal('SCAN_RESULT'),
  result: scanPortResultBodySchema.optional(),
  phase: scanPortPhaseSchema.optional().default('final'),
  pendingPeers: z.array(z.string()).optional(),
});

export const batchLineMessageSchema = z
  .object({
    type: z.literal('BATCH_LINE'),
    index: z.number(),
    total: z.number().optional(),
    status: z.string().optional(),
    raw: z.string().optional(),
    line: z.string().optional(),
    ok: z.boolean().optional(),
    error: z.string().optional(),
    errorKey: z.string().optional(),
  })
  .passthrough();

export const batchDoneMessageSchema = z.object({
  type: z.literal('BATCH_DONE'),
});

export const batchErrorMessageSchema = z.object({
  type: z.literal('BATCH_ERROR'),
  error: z.string().optional(),
  errorKey: z.string().optional(),
});

export type ScanSingleRequest = z.infer<typeof scanSingleRequestSchema>;
export type ScanBatchRequest = z.infer<typeof scanBatchRequestSchema>;
export type ScanResultMessage = z.infer<typeof scanResultMessageSchema>;
export type BatchLineMessage = z.infer<typeof batchLineMessageSchema>;
export type BatchDoneMessage = z.infer<typeof batchDoneMessageSchema>;
export type BatchErrorMessage = z.infer<typeof batchErrorMessageSchema>;

/** Port mesaj tipi → Zod şema haritası (request + response). */
export interface PortProtocolMap {
  SCAN_SINGLE: ScanSingleRequest;
  SCAN_BATCH: ScanBatchRequest;
  SCAN_RESULT: ScanResultMessage;
  BATCH_LINE: BatchLineMessage;
  BATCH_DONE: BatchDoneMessage;
  BATCH_ERROR: BatchErrorMessage;
}

export const portResponseSchemas = {
  SCAN_RESULT: scanResultMessageSchema,
  BATCH_LINE: batchLineMessageSchema,
  BATCH_DONE: batchDoneMessageSchema,
  BATCH_ERROR: batchErrorMessageSchema,
} as const;

export function safeParseScanSingleRequest(raw: unknown) {
  return scanSingleRequestSchema.safeParse(raw);
}

export function safeParseScanBatchRequest(raw: unknown) {
  return scanBatchRequestSchema.safeParse(raw);
}

export function safeParseScanResultMessage(raw: unknown) {
  return scanResultMessageSchema.safeParse(raw);
}

/**
 * UI preference `batchUseAbuse` → skip list.
 * Legacy `skipIntegrationIds` used only when preference omitted.
 */
export function resolveBatchSkipIntegrationIds(msg: {
  batchUseAbuse?: boolean;
  skipIntegrationIds?: readonly string[];
}): string[] | undefined {
  if (typeof msg.batchUseAbuse === 'boolean') {
    return msg.batchUseAbuse ? undefined : ['abuse'];
  }
  if (msg.skipIntegrationIds?.length) {
    return [...msg.skipIntegrationIds];
  }
  return undefined;
}
