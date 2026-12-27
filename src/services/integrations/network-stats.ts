// Kaynak başına ağ sonucu sayaçları — yalnız bellekte (chrome.storage.session); IOC, adres veya anahtar tutulmaz.

import type { NetworkCounter, NetworkStats } from '@/shared/integrations/network-outcome';

const SESSION_KEY = 'skuldsightNetworkStats';
const FLUSH_DELAY_MS = 1_000;

/** Counted since the last flush. Without storage.session it simply keeps growing here. */
let pending: NetworkStats = {};
let timer: ReturnType<typeof setTimeout> | undefined;
let chain: Promise<void> = Promise.resolve();

function sessionArea(): chrome.storage.StorageArea | null {
  try {
    return chrome?.storage?.session ?? null;
  } catch {
    return null;
  }
}

function add(into: NetworkStats, from: NetworkStats): NetworkStats {
  const out: NetworkStats = { ...into };
  for (const [id, counters] of Object.entries(from)) {
    const row = { ...out[id] };
    for (const [name, count] of Object.entries(counters) as Array<[NetworkCounter, number]>) {
      row[name] = (Number(row[name]) || 0) + count;
    }
    out[id] = row;
  }
  return out;
}

function flush(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  chain = chain.then(async () => {
    const area = sessionArea();
    if (!area || Object.keys(pending).length === 0) return;
    const batch = pending;
    pending = {};
    try {
      const stored = (await area.get(SESSION_KEY))?.[SESSION_KEY] as NetworkStats | undefined;
      await area.set({ [SESSION_KEY]: add(stored ?? {}, batch) });
    } catch {
      pending = add(batch, pending); // diagnostics must never fail a scan
    }
  });
  return chain;
}

export function countNetwork(integrationId: string, counter: NetworkCounter): void {
  pending = add(pending, { [integrationId]: { [counter]: 1 } });
  timer ??= setTimeout(() => void flush(), FLUSH_DELAY_MS);
}

/** Counts since the browser started. */
export async function readNetworkStats(): Promise<NetworkStats> {
  await flush();
  try {
    const stored = (await sessionArea()?.get(SESSION_KEY))?.[SESSION_KEY] as NetworkStats | undefined;
    return add(stored ?? {}, pending);
  } catch {
    return add({}, pending);
  }
}

export function resetNetworkStatsForTests(): void {
  clearTimeout(timer);
  timer = undefined;
  pending = {};
}
