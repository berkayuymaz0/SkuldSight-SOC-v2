// Tarama isteklerini kuyruğa alarak API baskısını dengeler.
// Tekil: concurrency 1; batch: concurrency 2.

import PQueue from 'p-queue';

const scanQueue = new PQueue({ concurrency: 1 });
const batchScanQueue = new PQueue({ concurrency: 2 });

export interface EnqueueScanOptions {
  signal?: AbortSignal;
}

// Tekil tarama (popup/content/context) — concurrency 1.
export function enqueueScan<T>(
  fn: () => Promise<T>,
  options: EnqueueScanOptions = {},
): Promise<T> {
  return scanQueue.add(fn, { signal: options.signal }) as Promise<T>;
}

// Batch satır taraması — concurrency 2.
export function enqueueBatchScan<T>(
  fn: () => Promise<T>,
  options: EnqueueScanOptions = {},
): Promise<T> {
  return batchScanQueue.add(fn, { signal: options.signal }) as Promise<T>;
}

/** Badge / getQueue için tekil kuyruk derinliği. */
export function queueDepth(): number {
  return scanQueue.size + scanQueue.pending;
}

export function batchQueueDepth(): number {
  return batchScanQueue.size + batchScanQueue.pending;
}

// Test ortamında her iki kuyruğu temizler.
export function resetScanQueueForTests(): void {
  scanQueue.clear();
  batchScanQueue.clear();
}
