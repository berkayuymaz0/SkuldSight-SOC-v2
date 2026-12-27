// Public lists matched on this device: Spamhaus DROP ranges and CISA KEV ids.
// Downloaded on first need; a missing list is an error, never "no match".

import { makeProviderError } from '@/core/integrations/provider-error';
import { cidrContains, parseCidr, parseIpNumber, type CidrRange } from '@/core/ioc/cidr';
import { integrationRequest } from '@/services/http-client';
import { logBackgroundError } from '@/shared/log-background-error';
import { storageGet, storageSet } from '@/shared/storage-gateway';
import { STORAGE_KEYS } from '@/shared/storage-keys';

export const LIST_FRESH_MS = 24 * 60 * 60_000;
export const LIST_MAX_AGE_MS = 7 * LIST_FRESH_MS;
/** After a failed download, wait before asking the provider again. */
export const LIST_RETRY_MS = 5 * 60_000;

/** `[cidr, sbl id]` */
type DropRow = [string, string];
type StoredList<T> = { fetchedAt: number; rows: T[] };

export interface ListState {
  fetchedAt: number;
  /** Older than a day because the last refresh failed. */
  stale: boolean;
}

interface ListSpec<T> {
  storageKey: string;
  download: () => Promise<T[]>;
  isRow: (row: unknown) => row is T;
}

function malformed(): Error {
  return makeProviderError('Unexpected reference list', 'errorReferenceListUnavailable');
}

function isDropRow(row: unknown): row is DropRow {
  return Array.isArray(row) && row.length === 2 && row.every((cell) => typeof cell === 'string');
}

/** NDJSON; the closing metadata line states the row count, so a cut-off file is noticed. */
export function parseDropList(text: string): DropRow[] {
  const rows: DropRow[] = [];
  let expected = -1;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let item: unknown;
    try {
      item = JSON.parse(line);
    } catch {
      throw malformed();
    }
    if (!item || typeof item !== 'object') throw malformed();
    const row = item as Record<string, unknown>;
    if (row.type === 'metadata') {
      expected = Number(row.records);
    } else if (typeof row.cidr === 'string' && parseCidr(row.cidr)) {
      rows.push([row.cidr, typeof row.sblid === 'string' && /^SBL\d{1,12}$/.test(row.sblid) ? row.sblid : '']);
    } else {
      throw malformed();
    }
  }
  if (rows.length === 0 || rows.length !== expected) throw malformed();
  return rows;
}

export function parseKevList(data: unknown): string[] {
  const list = (data as { vulnerabilities?: unknown } | null)?.vulnerabilities;
  if (!Array.isArray(list)) throw malformed();
  const ids = list
    .map((item: { cveID?: unknown } | null) => item?.cveID)
    .filter((id): id is string => typeof id === 'string' && /^CVE-\d{4}-\d{4,}$/.test(id));
  if (ids.length === 0) throw malformed();
  return ids;
}

async function downloadDrop(file: 'drop_v4' | 'drop_v6'): Promise<DropRow[]> {
  // A failed refresh must not skip the source: the stored copy still answers.
  const response = await integrationRequest({
    id: 'spamhaus',
    url: `https://www.spamhaus.org/drop/${file}.json`,
    responseType: 'text',
    redirect: 'error',
    trackHealth: false,
  });
  if (!response.ok) throw malformed();
  return parseDropList(response.text);
}

async function downloadKev(): Promise<string[]> {
  // Optional extra for InternetDB: its failure must not mark that source as down.
  const response = await integrationRequest({
    id: 'internetdb',
    url: 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json',
    redirect: 'error',
    trackHealth: false,
    useThrottle: false,
    retry: false,
  });
  if (!response.ok) throw malformed();
  return parseKevList(response.data);
}

const isText = (row: unknown): row is string => typeof row === 'string';

const DROP_V4: ListSpec<DropRow> = {
  storageKey: STORAGE_KEYS.referenceDropV4, download: () => downloadDrop('drop_v4'), isRow: isDropRow,
};
const DROP_V6: ListSpec<DropRow> = {
  storageKey: STORAGE_KEYS.referenceDropV6, download: () => downloadDrop('drop_v6'), isRow: isDropRow,
};
const KEV: ListSpec<string> = {
  storageKey: STORAGE_KEYS.referenceKev, download: downloadKev, isRow: isText,
};

const loaded = new Map<string, StoredList<unknown>>();
const inFlight = new Map<string, Promise<StoredList<unknown>>>();
const failedAt = new Map<string, number>();

function age(list: StoredList<unknown>): number {
  const value = Date.now() - list.fetchedAt;
  // A clock set back would otherwise keep a list "fresh" for good.
  return value < 0 ? Number.POSITIVE_INFINITY : value;
}

async function readStored<T>(spec: ListSpec<T>): Promise<StoredList<T> | null> {
  const known = loaded.get(spec.storageKey) as StoredList<T> | undefined;
  if (known) return known;
  const raw = (await storageGet([spec.storageKey]))[spec.storageKey] as Partial<StoredList<unknown>> | undefined;
  if (!raw || typeof raw.fetchedAt !== 'number' || !Array.isArray(raw.rows)) return null;
  if (raw.rows.length === 0 || !raw.rows.every(spec.isRow)) return null;
  const list: StoredList<T> = { fetchedAt: raw.fetchedAt, rows: raw.rows as T[] };
  loaded.set(spec.storageKey, list);
  return list;
}

async function refresh<T>(spec: ListSpec<T>): Promise<StoredList<T>> {
  const stored = await readStored(spec);
  if (stored && age(stored) < LIST_FRESH_MS) return stored;
  const usable = stored && age(stored) < LIST_MAX_AGE_MS ? stored : null;
  const lastFailure = failedAt.get(spec.storageKey);
  if (lastFailure === undefined || Math.abs(Date.now() - lastFailure) >= LIST_RETRY_MS) {
    try {
      const list: StoredList<T> = { rows: await spec.download(), fetchedAt: Date.now() };
      loaded.set(spec.storageKey, list);
      failedAt.delete(spec.storageKey);
      await storageSet({ [spec.storageKey]: list }).catch((err) => logBackgroundError('referenceList:save', err));
      return list;
    } catch {
      failedAt.set(spec.storageKey, Date.now());
    }
  }
  if (usable) return usable;
  throw makeProviderError('Reference list unavailable', 'errorReferenceListUnavailable');
}

function abortError(): Error {
  const error = new Error('Aborted');
  error.name = 'AbortError';
  return error;
}

/** Callers share one download; cancelling a scan only stops that scan's wait. */
async function getList<T>(spec: ListSpec<T>, signal?: AbortSignal): Promise<StoredList<T>> {
  if (signal?.aborted) throw abortError();
  let task = inFlight.get(spec.storageKey) as Promise<StoredList<T>> | undefined;
  if (!task) {
    task = refresh(spec).finally(() => inFlight.delete(spec.storageKey));
    inFlight.set(spec.storageKey, task);
  }
  if (!signal) return task;
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([task, aborted]);
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort);
  }
}

function stateOf(list: StoredList<unknown>): ListState {
  return { fetchedAt: list.fetchedAt, stale: age(list) >= LIST_FRESH_MS };
}

/** Parsed once per downloaded list; a batch checks many addresses against it. */
const parsedRanges = new WeakMap<object, { range: CidrRange; row: DropRow }[]>();

function rangesOf(list: StoredList<DropRow>): { range: CidrRange; row: DropRow }[] {
  let parsed = parsedRanges.get(list);
  if (!parsed) {
    parsed = list.rows.flatMap((row) => {
      const range = parseCidr(row[0]);
      return range ? [{ range, row }] : [];
    });
    parsedRanges.set(list, parsed);
  }
  return parsed;
}

export async function matchSpamhausDrop(
  ip: string,
  signal?: AbortSignal,
): Promise<ListState & { match: { cidr: string; sbl: string } | null }> {
  const address = parseIpNumber(ip);
  if (!address) throw makeProviderError('Invalid IP', 'errorKeylessInvalidIoc');
  const list = await getList(address.bits === 32 ? DROP_V4 : DROP_V6, signal);
  const hit = rangesOf(list).find(({ range }) => cidrContains(range, address));
  return { ...stateOf(list), match: hit ? { cidr: hit.row[0], sbl: hit.row[1] } : null };
}

/** CVE ids known to be exploited; rejects when no usable copy exists. */
export async function getKevIds(signal?: AbortSignal): Promise<ListState & { ids: ReadonlySet<string> }> {
  const list = await getList(KEV, signal);
  return { ...stateOf(list), ids: new Set(list.rows) };
}

export function resetReferenceListsForTests(): void {
  loaded.clear();
  inFlight.clear();
  failedAt.clear();
}
