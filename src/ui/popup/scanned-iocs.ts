// Bu pencerede biten taramaların hükmü; Sayfa sekmesi hangi satırların bakıldığını buradan gösterir.

import { detectIoc } from '@/core/ioc/detect';
import { hasAnyPendingPeer } from '@/shared/scan/peer-status';
import type { ScanResultPayload } from '@/ui/popup/state';

const levels = new Map<string, string>();

/** The page and the scan may spell the same indicator differently. */
function keyOf(ioc: string): string {
  const { kind, value } = detectIoc(ioc);
  return `${kind}:${kind === 'url' && URL.canParse(value) ? new URL(value).href : value}`;
}

/** Saved results are left out: their verdict may be old. */
export function noteScanned(payload: ScanResultPayload): void {
  const { ok, ioc, savedAt } = payload;
  if (ok && ioc && !savedAt && !hasAnyPendingPeer(payload)) {
    levels.set(keyOf(ioc), payload.threatLevel || 'unknown');
  }
}

export function scannedLevel(ioc: string): string | undefined {
  return levels.get(keyOf(ioc));
}
