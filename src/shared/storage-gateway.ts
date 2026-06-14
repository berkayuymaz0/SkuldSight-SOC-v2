// UI ve messaging katmanının kullandığı chrome.storage.local Promise sarmalayıcıları.
// Typed schema ve API key mantığı services/storage.ts içinde kalır.

/** chrome.storage.local.get — tüm okuma işlemlerinin ortak giriş noktası. */
export async function storageGet(
  keys: string | string[] | null,
): Promise<Record<string, unknown>> {
  const data = await chrome.storage.local.get(keys);
  return data as Record<string, unknown>;
}

/** chrome.storage.local.set — yazma işlemlerinin ortak giriş noktası. */
export async function storageSet(values: Record<string, unknown>): Promise<void> {
  await chrome.storage.local.set(values);
}

/** chrome.storage.local.remove — anahtar silme. */
export async function storageRemove(keys: string | string[]): Promise<void> {
  await chrome.storage.local.remove(keys);
}
