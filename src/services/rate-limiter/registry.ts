// Entegrasyon PQueue tabanlı rate limit yönetimi (id'ler catalog/defaults'tan).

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

function rateLimitIds(): IntegrationId[] {
  return Object.keys(DEFAULT_RATE_LIMITS);
}

let currentConfig: IntegrationRateLimits = { ...DEFAULT_RATE_LIMITS };
const queues = new Map<IntegrationId, PQueue>();

function normalizeConfigEntry(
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

function mergeRateLimitConfig(
  stored: Partial<IntegrationRateLimits> | null | undefined,
): IntegrationRateLimits {
  const out: IntegrationRateLimits = {};
  for (const id of rateLimitIds()) {
    const fallback = DEFAULT_RATE_LIMITS[id] ?? {
      enabled: false,
      intervalMs: 5_000,
      intervalCap: 1,
    };
    out[id] = normalizeConfigEntry(stored?.[id], fallback);
  }
  return out;
}

function createQueue(id: IntegrationId, config: IntegrationRateLimitConfig): PQueue {
  return new PQueue({
    concurrency: Number.POSITIVE_INFINITY,
    interval: config.intervalMs,
    intervalCap: config.intervalCap,
    carryoverIntervalCount: false,
    strict: id === 'vt',
  });
}

function rebuildQueues(config: IntegrationRateLimits): void {
  for (const id of rateLimitIds()) {
    const existing = queues.get(id);
    if (existing) {
      existing.clear();
      existing.pause();
    }
    const cfg = config[id];
    if (cfg) {
      queues.set(id, createQueue(id, cfg));
    }
  }
}

export function applyRateLimitConfig(stored: Partial<IntegrationRateLimits> | null | undefined): void {
  currentConfig = mergeRateLimitConfig(stored);
  rebuildQueues(currentConfig);
}

export async function applyStorageConfig(): Promise<void> {
  const data = await storageGet(INTEGRATION_RATE_LIMITS_KEY);
  const stored = data[INTEGRATION_RATE_LIMITS_KEY] as Partial<IntegrationRateLimits> | undefined;
  applyRateLimitConfig(stored);
}

export async function throttle<T>(
  id: IntegrationId,
  fn: () => Promise<T>,
  options?: { signal?: AbortSignal },
): Promise<T> {
  const config = currentConfig[id];
  if (!config?.enabled) {
    return fn();
  }
  const queue = queues.get(id);
  if (!queue) {
    throw new Error(`Unknown integration rate limiter: ${id}`);
  }
  if (queue.size > 0) {
    maybeNotifyQueueDepth(id, queue.size);
  }
  return queue.add(fn, { signal: options?.signal }) as Promise<T>;
}

export function queueDepth(id: IntegrationId): number {
  const config = currentConfig[id];
  if (!config?.enabled) {
    return 0;
  }
  const queue = queues.get(id);
  if (!queue) {
    return 0;
  }
  return queue.size + queue.pending;
}

export function getTotalQueueDepth(): number {
  return rateLimitIds().reduce((total, id) => total + queueDepth(id), 0);
}

export function getRateLimitConfig(): IntegrationRateLimits {
  const out: IntegrationRateLimits = {};
  for (const id of rateLimitIds()) {
    const cfg = currentConfig[id];
    if (cfg) {
      out[id] = { ...cfg };
    }
  }
  return out;
}

export function resetRateLimiterForTests(): void {
  applyRateLimitConfig(DEFAULT_RATE_LIMITS);
}

applyRateLimitConfig(DEFAULT_RATE_LIMITS);
