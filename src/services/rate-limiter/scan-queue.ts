// Tarama isteklerini tek eşzamanlılıkla sıraya alarak API baskısını dengeler.

import PQueue from 'p-queue';

const scanQueue = new PQueue({ concurrency: 1 });

export interface EnqueueScanOptions {
  signal?: AbortSignal;
}

// Tarama callback'ini global scan kuyruğuna ekler.
// signal ile bekleyen işler iptal edilebilir; çalışan iş fn içinde signal kontrolü yapmalıdır.
export function enqueueScan<T>(
  fn: () => Promise<T>,
  options: EnqueueScanOptions = {},
): Promise<T> {
  return scanQueue.add(fn, { signal: options.signal }) as Promise<T>;
}

// Kuyrukta bekleyen ve çalışan tarama sayısını döndürür.
export function queueDepth(): number {
  return scanQueue.size + scanQueue.pending;
}

// Test ortamında scan kuyruğunu temizler.
export function resetScanQueueForTests(): void {
  scanQueue.clear();
}
