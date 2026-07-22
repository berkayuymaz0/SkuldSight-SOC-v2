// Port (vt-single / vt-batch) request/response Zod sözleşmesi — sendMessage ProtocolMap'ten ayrı.

import { z } from 'zod';

import {
  batchDoneMessageSchema,
  batchErrorMessageSchema,
  batchLineMessageSchema,
  scanPortPhaseSchema,
  scanPortResultBodySchema,
  scanResultMessageSchema,
  safeParseScanResultMessage,
  type BatchDoneMessage,
  type BatchErrorMessage,
  type BatchLineMessage,
  type ScanPortPhase,
  type ScanResultMessage,
} from '@/core/schemas/scan-port-wire';
import { INTEGRATION_IDS } from '@/shared/integrations/catalog';

export {
  batchDoneMessageSchema,
  batchErrorMessageSchema,
  batchLineMessageSchema,
  scanPortPhaseSchema,
  scanPortResultBodySchema,
  scanResultMessageSchema,
  safeParseScanResultMessage,
  type BatchDoneMessage,
  type BatchErrorMessage,
  type BatchLineMessage,
  type ScanPortPhase,
  type ScanResultMessage,
};

export const MAX_MESSAGE_TYPE_LEN = 64;
export const MAX_SCAN_PAYLOAD_LEN = 4096;
export const MAX_BATCH_LINES = 250;
export const MAX_BATCH_LINE_LEN = 4096;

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

export type ScanSingleRequest = z.infer<typeof scanSingleRequestSchema>;
export type ScanBatchRequest = z.infer<typeof scanBatchRequestSchema>;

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
