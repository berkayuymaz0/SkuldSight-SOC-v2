// VT ve Abuse entegrasyonları için PQueue tabanlı rate limit yönetimi.

import PQueue from 'p-queue';

import {
  DEFAULT_RATE_LIMITS,
  INTEGRATION_RATE_LIMITS_KEY,
} from '@/shared/rate-limits';
import { storageGet } from '@/services/storage';
import { clampIntervalMs } from './configs';
import { maybeNotifyQueueDepth } from './notify-hook';
import type { IntegrationId, IntegrationRateLimitConfig, IntegrationRateLimits } from './types';

export { INTEGRATION_RATE_LIMITS_KEY } from '@/shared/rate-limits';

const INTEGRATION_IDS: IntegrationId[] = ['vt', 'abuse'];

let currentConfig: IntegrationRateLimits = { ...DEFAULT_RATE_LIMITS };
const queues = new Map<IntegrationId, PQueue>();

// Storage'dan okunan tek entegrasyon yapılandırmasını güvenli sınırlarla normalize eder.
function normalizeConfigEntry(
  id: IntegrationId,
  stored: Partial<IntegrationRateLimitConfig> | undefined,
  fallback: IntegrationRateLimitConfig,
): IntegrationRateLimitConfig {
  const base = stored ?? fallback;
  return {
    enabled: base.enabled ?? fallback.enabled,
    intervalMs: clampIntervalMs(base.intervalMs ?? fallback.intervalMs),
    intervalCap: Math.max(1, Math.round(base.intervalCap ?? fallback.intervalCap)),
  };
}

// Storage'daki kısmi yapılandırmayı varsayılanlarla birleştirip tam config üretir.
function mergeRateLimitConfig(
  stored: Partial<IntegrationRateLimits> | null | undefined,
): IntegrationRateLimits {
  return {
    vt: normalizeConfigEntry('vt', stored?.vt, DEFAULT_RATE_LIMITS.vt),
    abuse: normalizeConfigEntry('abuse', stored?.abuse, DEFAULT_RATE_LIMITS.abuse),
  };
}

// Entegrasyon rate limit ayarlarına göre PQueue örneği oluşturur.
// VT için strict (sliding window) modu etkin: API limitlerinde sınır patlamasını önler.
function createQueue(id: IntegrationId, config: IntegrationRateLimitConfig): PQueue {
  return new PQueue({
    concurrency: Number.POSITIVE_INFINITY,
    interval: config.intervalMs,
    intervalCap: config.intervalCap,
    carryoverIntervalCount: false,
    strict: id === 'vt',
  });
}

// Yapılandırma değişince mevcut kuyrukları temizleyip yeniden oluşturur.
function rebuildQueues(config: IntegrationRateLimits): void {
  for (const id of INTEGRATION_IDS) {
    const existing = queues.get(id);
    if (existing) {
      existing.clear();
      existing.pause();
    }
    queues.set(id, createQueue(id, config[id]));
  }
}

// Bellekteki rate limit yapılandırmasını günceller ve kuyrukları yeniden kurar.
export function applyRateLimitConfig(stored: Partial<IntegrationRateLimits> | null | undefined): void {
  currentConfig = mergeRateLimitConfig(stored);
  rebuildQueues(currentConfig);
}

// integrationRateLimits storage kaydını okuyup bellek içi kuyruk yapılandırmasını yeniden kurar.
export async function applyStorageConfig(): Promise<void> {
  const data = await storageGet(INTEGRATION_RATE_LIMITS_KEY);
  const stored = data[INTEGRATION_RATE_LIMITS_KEY] as Partial<IntegrationRateLimits> | undefined;
  applyRateLimitConfig(stored);
}

/**
 * Runs `fn` through the integration rate limiter when enabled; otherwise passes through.
 */
// Entegrasyon rate limiter etkinse fn'i kuyruğa alır; değilse doğrudan çalıştırır.
export async function throttle<T>(id: IntegrationId, fn: () => Promise<T>): Promise<T> {
  const config = currentConfig[id];
  if (!config.enabled) {
    return fn();
  }
  const queue = queues.get(id);
  if (!queue) {
    throw new Error(`Unknown integration rate limiter: ${id}`);
  }
  if (queue.size > 0) {
    maybeNotifyQueueDepth(id, queue.size);
  }
  return queue.add(fn);
}

// Belirtilen entegrasyon kuyruğundaki bekleyen + çalışan iş sayısını döndürür.
export function queueDepth(id: IntegrationId): number {
  const config = currentConfig[id];
  if (!config.enabled) {
    return 0;
  }
  const queue = queues.get(id);
  if (!queue) {
    return 0;
  }
  return queue.size + queue.pending;
}

// Tüm entegrasyon kuyruklarındaki toplam bekleyen iş sayısını döndürür.
export function getTotalQueueDepth(): number {
  return INTEGRATION_IDS.reduce((total, id) => total + queueDepth(id), 0);
}

// Bellekteki güncel rate limit yapılandırmasının kopyasını döndürür.
export function getRateLimitConfig(): IntegrationRateLimits {
  return {
    vt: { ...currentConfig.vt },
    abuse: { ...currentConfig.abuse },
  };
}

// Test ortamında rate limiter'ı varsayılan yapılandırmaya sıfırlar.
export function resetRateLimiterForTests(): void {
  applyRateLimitConfig(DEFAULT_RATE_LIMITS);
}

applyRateLimitConfig(DEFAULT_RATE_LIMITS);
