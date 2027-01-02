// Tarama isteklerini kuyruğa alarak API baskısını dengeler.
// Content ve UI tekilleri ayrı kuyruklar (birbirini bloklamaz); batch: concurrency 2.

import PQueue from 'p-queue';

const contentScanQueue = new PQueue({ concurrency: 1 });
const uiScanQueue = new PQueue({ concurrency: 1 });
const batchScanQueue = new PQueue({ concurrency: 2 });

/** Tekil tarama şeridi — content (sayfa) vs UI (popup/sidepanel/context). */
export type ScanQueueLane = 'content' | 'ui';

export interface EnqueueScanOptions {
  signal?: AbortSignal;
  /** Varsayılan: `ui`. */
  lane?: ScanQueueLane;
}

function singleQueue(lane: ScanQueueLane): PQueue {
  return lane === 'content' ? contentScanQueue : uiScanQueue;
}

// Tekil tarama — lane başına concurrency 1.
export function enqueueScan<T>(
  fn: () => Promise<T>,
  options: EnqueueScanOptions = {},
): Promise<T> {
  const lane: ScanQueueLane = options.lane === 'content' ? 'content' : 'ui';
  return singleQueue(lane).add(fn, { signal: options.signal }) as Promise<T>;
}

// Batch satır taraması — concurrency 2.
export function enqueueBatchScan<T>(
  fn: () => Promise<T>,
  options: EnqueueScanOptions = {},
): Promise<T> {
  return batchScanQueue.add(fn, { signal: options.signal }) as Promise<T>;
}

/** Badge / getQueue — lane verilirse o şerit; yoksa her iki tekil kuyruk. */
export function queueDepth(lane?: ScanQueueLane): number {
  if (lane === 'content') {
    return contentScanQueue.size + contentScanQueue.pending;
  }
  if (lane === 'ui') {
    return uiScanQueue.size + uiScanQueue.pending;
  }
  return (
    contentScanQueue.size +
    contentScanQueue.pending +
    uiScanQueue.size +
    uiScanQueue.pending
  );
}

/**
 * Popup badge: scans that have not started yet, across all lanes (content, ui,
 * batch). Running scans and provider HTTP requests are not counted.
 */
export function waitingScanCount(): number {
  return contentScanQueue.size + uiScanQueue.size + batchScanQueue.size;
}

// Test ortamında tüm kuyrukları temizler.
export function resetScanQueueForTests(): void {
  contentScanQueue.clear();
  uiScanQueue.clear();
  batchScanQueue.clear();
}
