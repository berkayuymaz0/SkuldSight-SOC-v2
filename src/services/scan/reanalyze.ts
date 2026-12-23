// VirusTotal reanalysis isteği ve tamamlanma poll'u.

import { assertPublicRoutableIp, detectIoc } from '@/core/ioc/detect';
import {
  pollVtAnalysis,
  urlToVtId,
  vtFetch,
} from '@/services/integrations/vt';

import type { ProviderError } from '@/core/integrations/provider-error';
import { makeProviderError } from '@/core/integrations/provider-error';
import { ensurePluginsRegistered } from '@/services/integrations/register-all';
import { getPlugins } from '@/services/integrations/registry';
import { scanIoc, toWireScanPayload, type WireScanRunResult } from './orchestrator';
import { policyToOptions, ReanalyzeSyncOnly } from './policy';

export interface VtReanalyzeMessage {
  iocKind?: string;
  ioc?: string;
  vtObjectId?: string;
  waitForCompletion?: boolean;
  onProgress?: (progress: {
    status: string;
    attempt: number;
    maxAttempts: number;
  }) => void;
}

export interface VtReanalyzeResult {
  ok: boolean;
  iocKind: string;
  ioc: string;
  vtObjectId: string;
  analysisId: string;
  poll?: Awaited<ReturnType<typeof pollVtAnalysis>>;
  /** Wire-safe scan payload (presentation-based) — no SW-internal scanResult (ADR-010). */
  scan?: WireScanRunResult;
}

// VT reanalysis isteği için nesne kimliğini IoC türüne göre belirler.
function resolveVtObjectIdForReanalyze(
  iocKind: string,
  ioc: string,
  vtObjectId?: string,
): string {
  const stored = String(vtObjectId ?? '').trim();
  if (stored) {
    return stored;
  }
  const value = String(ioc ?? '').trim();
  if (!value) {
    return '';
  }
  if (iocKind === 'url') {
    return urlToVtId(value);
  }
  if (iocKind === 'ip' || iocKind === 'domain' || iocKind === 'file') {
    return value;
  }
  return '';
}

// IoC türüne göre VT reanalysis API yolunu oluşturur.
function vtReanalyzePath(iocKind: string, objectId: string): string {
  const id = encodeURIComponent(objectId);
  if (iocKind === 'ip') {
    return `/ip_addresses/${id}/analyse`;
  }
  if (iocKind === 'domain') {
    return `/domains/${id}/analyse`;
  }
  if (iocKind === 'file') {
    return `/files/${id}/analyse`;
  }
  if (iocKind === 'url') {
    return `/urls/${id}/analyse`;
  }
  return '';
}

// Desteklenmeyen reanalysis isteği için i18n anahtarlı hata üretir.
function makeReanalyzeError(message: string): ProviderError {
  return makeProviderError(message, 'errorVtReanalyzeUnsupported', {});
}

/** Yeniden analiz yalnız VT raporunu tazeler; diğer sağlayıcıların kotası harcanmaz. */
function nonVtPeerIds(): string[] {
  ensurePluginsRegistered();
  return getPlugins().map((plugin) => plugin.id).filter((id) => id !== 'vt');
}

// Desteklenen IoC türleri için VT reanalysis POST atar; istenirse poll ile tamamlanmayı bekler.
export async function requestVtReanalysis(message: VtReanalyzeMessage): Promise<VtReanalyzeResult> {
  const iocKind = String(message?.iocKind ?? '').toLowerCase();
  const ioc = String(message?.ioc ?? '').trim();
  if (!ioc || !['ip', 'domain', 'url', 'file'].includes(iocKind)) {
    throw makeReanalyzeError('Unsupported IoC for reanalysis');
  }
  if (iocKind === 'ip') {
    assertPublicRoutableIp(ioc);
  }
  const objectId = resolveVtObjectIdForReanalyze(iocKind, ioc, message?.vtObjectId);
  if (!objectId) {
    throw makeReanalyzeError('Could not resolve VirusTotal object id');
  }
  const path = vtReanalyzePath(iocKind, objectId);
  if (!path) {
    throw makeReanalyzeError('Unsupported IoC for reanalysis');
  }
  const json = (await vtFetch(path, { method: 'POST' }, { iocKind })) as {
    data?: { id?: string };
  };
  const analysisId = json?.data?.id ? String(json.data.id) : '';
  const result: VtReanalyzeResult = {
    ok: true,
    iocKind,
    ioc,
    vtObjectId: objectId,
    analysisId,
  };
  if (message?.waitForCompletion && analysisId) {
    const poll = await pollVtAnalysis(analysisId, {
      iocKind,
      onProgress: message.onProgress,
    });
    result.poll = poll;
    if (poll.ok) {
      const detected = detectIoc(ioc);
      if (detected.kind !== 'unknown') {
        result.scan = toWireScanPayload(
          await scanIoc(detected, {
            ...policyToOptions(ReanalyzeSyncOnly),
            skipIntegrationIds: nonVtPeerIds(),
          }),
        );
      }
    }
  }
  return result;
}
