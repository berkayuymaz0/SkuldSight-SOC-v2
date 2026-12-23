// Entegrasyon PQueue tabanlı rate limit yönetimi (id'ler catalog/defaults'tan).

import PQueue from 'p-queue';

import {
  DEFAULT_RATE_LIMITS,
  INTEGRATION_RATE_LIMITS_KEY,
} from '@/shared/rate-limits';
import { storageGet } from '@/services/storage';
import { clampIntervalMs } from './configs';
import { maybeNotifyQueueDepth } from './notify-hook';
import { peekThrottlePriority } from './request-priority';
import type { IntegrationId, IntegrationRateLimitConfig, IntegrationRateLimits } from './types';

export { INTEGRATION_RATE_LIMITS_KEY } from '@/shared/rate-limits';

function rateLimitIds(): IntegrationId[] {
  return Object.keys(DEFAULT_RATE_LIMITS);
}

let currentConfig: IntegrationRateLimits = { ...DEFAULT_RATE_LIMITS };
const queues = new Map<IntegrationId, PQueue>();
/** A queued job that has not started; `resubmit` re-queues it after a rebuild. */
interface Waiter {
  controller: AbortController;
  resubmit: () => void;
}
const waitingTasks = new WeakMap<PQueue, Set<Waiter>>();
/** Recent request start times per provider — a rebuilt queue must honor them. */
const recentStarts = new Map<IntegrationId, number[]>();
const RECENT_STARTS_KEPT = 32;
/** Pending timers that start a rebuilt queue once the old window has passed. */
const deferredStarts = new Map<IntegrationId, ReturnType<typeof setTimeout>>();
/**
 * Storage config load in progress (null when idle); throttle waits for it so a
 * cold start uses the user's limits. Not awaited when idle: callers rely on the
 * job being queued synchronously (queue depth, priority order).
 */
let storageConfigLoad: Promise<void> | null = null;

/** Abort reason for waiting jobs moved to a rebuilt queue (never surfaces to callers). */
class RequeueSignal extends Error {
  constructor() {
    super('Rate limit settings changed before request started');
    this.name = 'AbortError';
  }
}

function recordStart(id: IntegrationId): void {
  const list = recentStarts.get(id) ?? [];
  list.push(Date.now());
  if (list.length > RECENT_STARTS_KEPT) {
    list.splice(0, list.length - RECENT_STARTS_KEPT);
  }
  recentStarts.set(id, list);
}

/** Delay before a new queue may start so that the last `cap` starts fit its window. */
function startDelayFor(id: IntegrationId, config: IntegrationRateLimitConfig): number {
  const list = recentStarts.get(id) ?? [];
  if (list.length < config.intervalCap) {
    return 0;
  }
  const oldestInWindow = list[list.length - config.intervalCap]!;
  return Math.max(0, oldestInWindow + config.intervalMs - Date.now());
}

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
  const delay = startDelayFor(id, config);
  const queue = new PQueue({
    autoStart: delay === 0,
    concurrency: Number.POSITIVE_INFINITY,
    interval: config.intervalMs,
    intervalCap: config.intervalCap,
    carryoverIntervalCount: false,
    strict: id === 'vt',
  });
  waitingTasks.set(queue, new Set());
  const pendingStart = deferredStarts.get(id);
  if (pendingStart !== undefined) {
    clearTimeout(pendingStart);
    deferredStarts.delete(id);
  }
  if (delay > 0) {
    deferredStarts.set(id, setTimeout(() => {
      deferredStarts.delete(id);
      queue.start();
    }, delay));
  }
  return queue;
}

function configEntryEqual(
  a: IntegrationRateLimitConfig | undefined,
  b: IntegrationRateLimitConfig | undefined,
): boolean {
  if (!a || !b) {
    return a === b;
  }
  return a.enabled === b.enabled && a.intervalMs === b.intervalMs && a.intervalCap === b.intervalCap;
}

function rebuildQueues(config: IntegrationRateLimits): Waiter[] {
  const moved: Waiter[] = [];
  for (const id of rateLimitIds()) {
    const cfg = config[id];
    const existing = queues.get(id);
    if (existing && configEntryEqual(currentConfig[id], cfg)) {
      continue;
    }
    if (existing) {
      // p-queue.clear() drops waiting jobs without settling their add() promises.
      // Pause first so no obsolete job starts, detach every waiter, and let the
      // caller resubmit them (in order) once the new config is current.
      existing.pause();
      const waiters = [...(waitingTasks.get(existing) ?? [])];
      waitingTasks.get(existing)?.clear();
      for (const waiter of waiters) {
        waiter.controller.abort(new RequeueSignal());
      }
      moved.push(...waiters);
      existing.clear();
    }
    if (cfg) {
      queues.set(id, createQueue(id, cfg));
    }
  }
  return moved;
}

export function applyRateLimitConfig(stored: Partial<IntegrationRateLimits> | null | undefined): void {
  const next = mergeRateLimitConfig(stored);
  const moved = rebuildQueues(next);
  currentConfig = next;
  // Synchronous and in original order: requests that were already waiting stay
  // ahead of ones issued after the settings change.
  for (const waiter of moved) {
    waiter.resubmit();
  }
}

export function applyStorageConfig(): Promise<void> {
  const load = (async () => {
    const data = await storageGet(INTEGRATION_RATE_LIMITS_KEY);
    const stored = data[INTEGRATION_RATE_LIMITS_KEY] as Partial<IntegrationRateLimits> | undefined;
    applyRateLimitConfig(stored);
  })();
  const settled = load.catch(() => {}).finally(() => {
    if (storageConfigLoad === settled) {
      storageConfigLoad = null;
    }
  });
  storageConfigLoad = settled;
  return load;
}

export async function throttle<T>(
  id: IntegrationId,
  fn: () => Promise<T>,
  options?: { signal?: AbortSignal; priority?: number },
): Promise<T> {
  if (storageConfigLoad) {
    await storageConfigLoad;
  }
  const callerSignal = options?.signal;
  const priority = options?.priority ?? peekThrottlePriority(callerSignal) ?? 0;
  let notified = false;

  return new Promise<T>((resolve, reject) => {
    const runDirect = () => {
      new Promise<T>((r) => r(fn())).then(resolve, reject);
    };
    const submit = (): void => {
      if (callerSignal?.aborted) {
        reject(callerSignal.reason);
        return;
      }
      const config = currentConfig[id];
      if (!config?.enabled) {
        runDirect();
        return;
      }
      const queue = queues.get(id);
      if (!queue) {
        reject(new Error(`Unknown integration rate limiter: ${id}`));
        return;
      }
      if (!notified && queue.size > 0) {
        notified = true;
        maybeNotifyQueueDepth(id, queue.size, priority);
      }
      const controller = new AbortController();
      const waiting = waitingTasks.get(queue)!;
      const waiter: Waiter = { controller, resubmit: submit };
      waiting.add(waiter);
      const signal = callerSignal
        ? AbortSignal.any([callerSignal, controller.signal])
        : controller.signal;
      queue.add(async () => {
        // Once started, only the caller's signal may cancel this request.
        waiting.delete(waiter);
        recordStart(id);
        return fn();
      }, { signal, priority }).then(
        (value) => resolve(value as T),
        (err: unknown) => {
          waiting.delete(waiter);
          if (controller.signal.reason instanceof RequeueSignal) {
            return; // moved to the rebuilt queue; the resubmission settles the caller
          }
          reject(err);
        },
      );
    };
    submit();
  });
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
  for (const timer of deferredStarts.values()) {
    clearTimeout(timer);
  }
  deferredStarts.clear();
  recentStarts.clear();
  storageConfigLoad = null;
  applyRateLimitConfig(DEFAULT_RATE_LIMITS);
}

applyRateLimitConfig(DEFAULT_RATE_LIMITS);
