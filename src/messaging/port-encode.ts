// Outbound port wire encoders — BG posts only Zod-validated SCAN_RESULT / BATCH_* envelopes.

import {
  batchDoneMessageSchema,
  batchErrorMessageSchema,
  batchLineMessageSchema,
  batchWaitMessageSchema,
  scanResultMessageSchema,
  type BatchDoneMessage,
  type BatchErrorMessage,
  type BatchLineMessage,
  type BatchWaitMessage,
  type ScanResultMessage,
} from '@/core/schemas/scan-port-wire';

function encodeFail(label: string, error: unknown): null {
  // PII-safe: Zod issues can echo IoC/URL from the rejected payload.
  const name = error instanceof Error ? error.name : 'Error';
  console.error(`[SkuldSight:ports:encode:${label}]`, name);
  return null;
}

/** Validate + brand a SCAN_RESULT envelope for vt-single. */
export function encodeScanResult(
  fields: Omit<ScanResultMessage, 'type'> | Record<string, unknown>,
): ScanResultMessage | null {
  const parsed = scanResultMessageSchema.safeParse({
    type: 'SCAN_RESULT',
    ...fields,
  });
  if (!parsed.success) {
    return encodeFail('SCAN_RESULT', parsed.error);
  }
  return parsed.data;
}

/** Validate + brand a BATCH_LINE envelope (`result` nested like SCAN_RESULT). */
export function encodeBatchLine(
  fields: Omit<BatchLineMessage, 'type'> | Record<string, unknown>,
): BatchLineMessage | null {
  const parsed = batchLineMessageSchema.safeParse({
    type: 'BATCH_LINE',
    ...fields,
  });
  if (!parsed.success) {
    return encodeFail('BATCH_LINE', parsed.error);
  }
  return parsed.data;
}

export function encodeBatchWait(fields: Omit<BatchWaitMessage, 'type'> = {}): BatchWaitMessage | null {
  const parsed = batchWaitMessageSchema.safeParse({ type: 'BATCH_WAIT', ...fields });
  return parsed.success ? parsed.data : encodeFail('BATCH_WAIT', parsed.error);
}

export function encodeBatchDone(
  fields: Omit<BatchDoneMessage, 'type'> | Record<string, unknown> = {},
): BatchDoneMessage | null {
  const parsed = batchDoneMessageSchema.safeParse({
    type: 'BATCH_DONE',
    ...fields,
  });
  if (!parsed.success) {
    return encodeFail('BATCH_DONE', parsed.error);
  }
  return parsed.data;
}

export function encodeBatchError(
  fields: Omit<BatchErrorMessage, 'type'> | Record<string, unknown>,
): BatchErrorMessage | null {
  const parsed = batchErrorMessageSchema.safeParse({
    type: 'BATCH_ERROR',
    ...fields,
  });
  if (!parsed.success) {
    return encodeFail('BATCH_ERROR', parsed.error);
  }
  return parsed.data;
}
