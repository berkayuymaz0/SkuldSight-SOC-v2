// Yazılmakta olan IoC listesi — yalnız bellekte (chrome.storage.session), diske yazılmaz.

export const SCAN_INPUT_DRAFT_KEY = 'skuldsightScanDraft';

function sessionArea(): chrome.storage.StorageArea | null {
  try {
    return chrome?.storage?.session ?? null;
  } catch {
    return null;
  }
}

/** Not debounced: the popup can close right after a keystroke. */
export async function saveScanDraft(text: string): Promise<void> {
  const area = sessionArea();
  if (!area) return;
  if (text.trim()) {
    await area.set({ [SCAN_INPUT_DRAFT_KEY]: text });
  } else {
    await area.remove(SCAN_INPUT_DRAFT_KEY);
  }
}

export async function readScanDraft(): Promise<string> {
  const area = sessionArea();
  if (!area) return '';
  const value = (await area.get(SCAN_INPUT_DRAFT_KEY))?.[SCAN_INPUT_DRAFT_KEY];
  return typeof value === 'string' ? value : '';
}
