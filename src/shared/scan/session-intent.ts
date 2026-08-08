// chrome.storage.session scan intent — cancel/overlap signal (ADR-011 / B5).

export const SCAN_SESSION_INTENT_KEY = 'skuldsightScanIntent';

export type ScanSessionIntent = {
  ioc: string;
  source: string;
  startedAt: number;
};

function sessionArea(): chrome.storage.StorageArea | null {
  try {
    return chrome?.storage?.session ?? null;
  } catch {
    return null;
  }
}

/** Scan start — fire-and-forget write (product cancel UI can read later). */
export async function writeScanSessionIntent(intent: ScanSessionIntent): Promise<void> {
  const area = sessionArea();
  if (!area) {
    return;
  }
  await area.set({ [SCAN_SESSION_INTENT_KEY]: intent });
}

/** Scan final / abort — clear intent. */
export async function clearScanSessionIntent(): Promise<void> {
  const area = sessionArea();
  if (!area) {
    return;
  }
  try {
    await area.remove(SCAN_SESSION_INTENT_KEY);
  } catch (err) {
    const { logBackgroundError } = await import('@/shared/log-background-error');
    logBackgroundError('scan:sessionIntentClear', err);
  }
}
