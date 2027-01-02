// Heimdal ayarları ve listeleri için tek yazma sırası: okuyup değiştiren işler birbirinin üstüne yazmasın.

import { storageGet, storageSet } from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/storage-keys';
import { readVulnPrefs, type VulnPrefs } from '@/shared/vulns';

export async function getVulnPrefs(): Promise<VulnPrefs> {
  return readVulnPrefs((await storageGet(STORAGE_KEYS.vulnPrefs))[STORAGE_KEYS.vulnPrefs]);
}

export async function readList<T>(key: string): Promise<T[]> {
  const value = (await storageGet(key))[key];
  return Array.isArray(value) ? (value as T[]) : [];
}

let queue: Promise<unknown> = Promise.resolve();

/** Replaces the list with what `change` returns. Do not nest: the inner call would wait for the outer one. */
export function updateList<T>(key: string, change: (list: T[]) => T[]): Promise<T[]> {
  const run = async (): Promise<T[]> => {
    const next = change(await readList<T>(key));
    await storageSet({ [key]: next });
    return next;
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}
