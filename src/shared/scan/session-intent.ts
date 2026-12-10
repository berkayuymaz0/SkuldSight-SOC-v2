// chrome.storage.session scan intent — cancel/overlap signal (ADR-011 / B5).

export const SCAN_SESSION_INTENT_KEY = 'skuldsightScanIntent';

export type ScanSessionIntent = {
  ioc: string;
  source: string;
  startedAt: number;
  /** Optional run id for orphan reclaim (Wave 9). */
  scanId?: string;
  pendingPeers?: string[];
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

/** Read current session intent (SW wake / orphan reclaim). */
async function readScanSessionIntent(): Promise<ScanSessionIntent | null> {
  const area = sessionArea();
  if (!area) {
    return null;
  }
  try {
    const data = await area.get(SCAN_SESSION_INTENT_KEY);
    const raw = data?.[SCAN_SESSION_INTENT_KEY] as ScanSessionIntent | undefined;
    if (!raw || typeof raw.ioc !== 'string' || typeof raw.startedAt !== 'number') {
      return null;
    }
    return raw;
  } catch (err) {
    const { logBackgroundError } = await import('@/shared/log-background-error');
    logBackgroundError('scan:sessionIntentRead', err);
    return null;
  }
}

/**
 * On SW wake: if a stale intent remains (worker died mid-scan), clear it.
 * UI orphan watchdogs still soft-finalize sticky context; this removes the false resilience seam.
 */
export async function reclaimOrphanScanIntent(maxAgeMs = 5 * 60_000): Promise<ScanSessionIntent | null> {
  const intent = await readScanSessionIntent();
  if (!intent) {
    return null;
  }
  if (Date.now() - intent.startedAt > maxAgeMs) {
    await clearScanSessionIntent();
    return intent;
  }
  // Still "fresh" — leave for live port; caller may clear on next final.
  return intent;
}
