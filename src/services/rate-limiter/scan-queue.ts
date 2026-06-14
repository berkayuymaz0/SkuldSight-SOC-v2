// Tarama isteklerini tek eşzamanlılıkla sıraya alarak API baskısını dengeler.

import PQueue from 'p-queue';

const scanQueue = new PQueue({ concurrency: 1 });

// Tarama callback'ini global scan kuyruğuna ekler.
export function enqueueScan<T>(fn: () => Promise<T>): Promise<T> {
  return scanQueue.add(fn);
}

// Kuyrukta bekleyen ve çalışan tarama sayısını döndürür.
export function queueDepth(): number {
  return scanQueue.size + scanQueue.pending;
}

// Test ortamında scan kuyruğunu temizler.
export function resetScanQueueForTests(): void {
  scanQueue.clear();
}
