// Heimdal API istemcisi. Kullanıcı Heimdal'ı açmadan hiçbir istek atılmaz.
// Tarama kaynağı değildir: entegrasyon kataloğuna girmez, ama çıkış yine http-client üzerindendir (ADR-018).

import PQueue from 'p-queue';

import { parseVulnDetail, parseVulnEvents, parseVulnList, type VulnBrief, type VulnDetail, type VulnEvent } from '@/core/schemas/vulns';
import { kyFetchWithRetry } from '@/services/http-client';
import { HEIMDAL_ORIGIN } from '@/shared/vulns';

import { getVulnPrefs } from './store';

export type VulnErrorCode = 'disabled' | 'network' | 'rateLimited' | 'server' | 'notFound' | 'watchFull';

export class VulnError extends Error {
  constructor(readonly code: VulnErrorCode) {
    super(`heimdal_${code}`);
    this.name = 'VulnError';
  }
}

const SEARCH_LIMIT = 20;
const EVENT_LIMIT = 500;
const TIMEOUT_MS = 15_000;
const CACHE_MS = 10 * 60_000;
const CACHE_MAX = 60;
const LEVEL_CACHE_MAX = 300;
const RETRY = {
  maxAttempts: 2, backoffBaseMs: 1_000, backoffMaxMs: 5_000,
  retryOnStatus: (status: number) => status === 429 || status >= 500,
};

/** The server allows 120 requests a minute per address, shared by everyone behind it. */
const queue = new PQueue({ concurrency: 4 });

async function request(path: string, body?: unknown): Promise<{ status: number; data: unknown }> {
  let answer: Awaited<ReturnType<typeof kyFetchWithRetry>>;
  try {
    answer = await kyFetchWithRetry(`${HEIMDAL_ORIGIN}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      ...(body === undefined ? {} : { json: body }),
      credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', timeout: TIMEOUT_MS,
    }, RETRY);
  } catch {
    // The original error holds the request, and with it a subscription address.
    throw new VulnError('network');
  }
  let data: unknown = null;
  try {
    data = JSON.parse(answer.text);
  } catch {
    // Not JSON, e.g. a proxy's login page: callers see null.
  }
  return { status: answer.response.status, data };
}

async function get(path: string): Promise<unknown> {
  if (!(await getVulnPrefs()).enabled) {
    throw new VulnError('disabled');
  }
  const { status, data } = await queue.add(() => request(path));
  if (status === 200 && data !== null) return data;
  throw new VulnError(status === 404 ? 'notFound' : status === 429 ? 'rateLimited' : 'server');
}

function required<T>(value: T | null): T {
  if (value === null) throw new VulnError('server');
  return value;
}

const listPath = (q: string, limit: number): string =>
  `/api/vulns?${new URLSearchParams({ q, levels: '3,2,1,0', sort: 'level', limit: String(limit) }).toString()}`;

export async function searchVulns(query: string): Promise<{ total: number; items: VulnBrief[] }> {
  return required(parseVulnList(await get(listPath(query, SEARCH_LIMIT))));
}

/** Current level and KEV state, never from the cache; null when Heimdal does not know the CVE. */
export async function fetchVulnBrief(cve: string): Promise<VulnBrief | null> {
  return required(parseVulnList(await get(listPath(cve, 1)))).items.find((item) => item.cve === cve) ?? null;
}

const levels = new Map<string, { at: number; brief: VulnBrief | null }>();
/** One place in the queue stays free for what the user opens meanwhile. */
const LEVEL_WORKERS = 3;

/** What Heimdal knows about these CVEs. Stops at the first refusal; fails only when it has nothing. */
export async function getVulnLevels(cves: readonly string[]): Promise<VulnBrief[]> {
  if (!(await getVulnPrefs()).enabled) {
    throw new VulnError('disabled');
  }
  const fresh = (cve: string): boolean => Date.now() - (levels.get(cve)?.at ?? -Infinity) < CACHE_MS;
  const pending = [...new Set(cves)].filter((cve) => !fresh(cve));
  let failure: unknown;
  await Promise.all(Array.from({ length: LEVEL_WORKERS }, async () => {
    for (let cve = pending.shift(); cve && !failure; cve = pending.shift()) {
      try {
        levels.set(cve, { at: Date.now(), brief: await fetchVulnBrief(cve) });
      } catch (error) {
        failure ??= error;
      }
    }
  }));
  const found = cves.flatMap((cve) => (fresh(cve) ? levels.get(cve)?.brief ?? [] : []));
  while (levels.size > LEVEL_CACHE_MAX) {
    levels.delete(levels.keys().next().value!);
  }
  if (failure && !found.length) throw failure;
  return found;
}

const details = new Map<string, { at: number; detail: VulnDetail }>();

export async function getVulnDetail(cve: string): Promise<VulnDetail> {
  const cached = details.get(cve);
  if (cached && Date.now() - cached.at < CACHE_MS && (await getVulnPrefs()).enabled) {
    return cached.detail;
  }
  const detail = required(parseVulnDetail(await get(`/api/vulns/${encodeURIComponent(cve)}`)));
  details.delete(cve);
  details.set(cve, { at: Date.now(), detail });
  if (details.size > CACHE_MAX) {
    details.delete(details.keys().next().value!);
  }
  return detail;
}

/** A change was announced: the next look must show it. */
export function forgetVulnDetail(cve: string): void {
  details.delete(cve);
  levels.delete(cve);
}

export async function fetchVulnEvents(): Promise<VulnEvent[]> {
  return required(parseVulnEvents(await get(`/api/events?limit=${String(EVENT_LIMIT)}`)));
}

export async function fetchPushKey(): Promise<string> {
  const key = ((await get('/api/push/key')) as { publicKey?: unknown }).publicKey;
  return required(typeof key === 'string' && key ? key : null);
}

/** Registration calls; also needed to unsubscribe after Heimdal was turned off. */
export function callPush(name: 'subscribe' | 'renew' | 'status' | 'unsubscribe' | 'test', body: object): Promise<{ status: number; data: unknown }> {
  return request(`/api/push/${name}`, body);
}

export function resetVulnClientForTests(): void {
  details.clear();
  levels.clear();
}
