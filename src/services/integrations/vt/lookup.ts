// VirusTotal peer lookup — bağımsız IoC taraması (orchestrator fan-out girişi).

import { assertPublicRoutableIp, type DetectedIoc } from '@/core/ioc/detect';
import type { IntegrationLookupResult } from '@/core/integrations';
import {
  extractIocDetails,
  extractStats,
  guiPermalink,
  pollVtAnalysis,
  threatLevel,
  urlToVtId,
  vtFetch,
  type ScanPayload,
  type ThreatLevel,
  type VtApiError,
  type VtStats,
} from '@/services/integrations/vt';
import type { LookupContext } from '@/services/integrations/types';
import { bindThrottlePriority, peekThrottlePriority } from '@/services/rate-limiter';
import { getStoredApiKeyState, storageGet } from '@/services/storage';
import { API_KEY_TTL_DAYS_KEY } from '@/shared/storage-keys';
import { normalizeApiKeyTtlDays, STORAGE_KEYS } from '@/shared/core';
import { peerData } from '@/core/integrations';
import { makeProviderError, toLookupError } from '@/core/integrations/provider-error';
import { prepareUrlForExternalScan } from '@/shared/ioc';
import type { RuntimeFlags } from '@/shared/presets';

import {
  attachRelationshipPreview,
  enrichScanPayload,
  fetchFileMitreTechniques,
  VT_REL_PREVIEW_BY_KIND,
  VT_REL_SECONDARY_BY_KIND,
} from './enrich';

const SKIP_EXTRAS_FLAGS: RuntimeFlags = {
  relPreview: false,
  relSecondary: false,
  engineBreakdown: false,
  mitre: false,
};

function resolveScanFlags(ctx: LookupContext): RuntimeFlags {
  const fromSettings = ctx.settings?.scanFlags;
  if (fromSettings && typeof fromSettings === 'object') {
    return fromSettings as RuntimeFlags;
  }
  return SKIP_EXTRAS_FLAGS;
}

/** Peer deadline headroom left for returning the result once extras are cut off. */
const VT_EXTRAS_MARGIN_MS = 2_000;
/** Headroom after the last analysis poll: one 16 s limiter slot plus the final report GET. */
const VT_POLL_MARGIN_MS = 25_000;

function hasExtras(detected: DetectedIoc, skipExtras: boolean, flags: RuntimeFlags): boolean {
  return !skipExtras && (flags.relPreview || (flags.mitre && detected.kind === 'file'));
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) {
    return;
  }
  const err = new Error('Scan aborted');
  err.name = 'AbortError';
  throw err;
}

async function fetchDomain(domain: string, signal?: AbortSignal): Promise<unknown> {
  throwIfAborted(signal);
  return vtFetch(`/domains/${encodeURIComponent(domain)}`, { method: 'GET', signal }, { iocKind: 'domain' });
}

async function fetchFile(hash: string, signal?: AbortSignal): Promise<unknown> {
  throwIfAborted(signal);
  return vtFetch(`/files/${encodeURIComponent(hash)}`, { method: 'GET', signal }, { iocKind: 'file' });
}

async function fetchIp(ip: string, signal?: AbortSignal): Promise<unknown> {
  throwIfAborted(signal);
  assertPublicRoutableIp(ip);
  return vtFetch(
    `/ip_addresses/${encodeURIComponent(ip)}`,
    { method: 'GET', signal },
    { iocKind: 'ip' },
  );
}

async function fetchUrlObject(
  urlStr: string,
  opts: { skipPolling?: boolean; signal?: AbortSignal; deadlineAt?: number } = {},
): Promise<unknown> {
  const meta = { iocKind: 'url' };
  const signal = opts.signal;
  const shouldPoll = opts.skipPolling !== true;
  throwIfAborted(signal);
  const urlId = urlToVtId(urlStr);
  if (urlId) {
    try {
      return await vtFetch(`/urls/${encodeURIComponent(urlId)}`, { method: 'GET', signal }, meta);
    } catch (e) {
      throwIfAborted(signal);
      const err = e as VtApiError;
      // Without polling (batch) a submission could not be read back: report "not in VT"
      // instead of publishing the URL and spending two more requests.
      if (err.vtStatus !== 404 || !shouldPoll) {
        throw e;
      }
    }
  }
  throwIfAborted(signal);
  const posted = (await vtFetch(
    '/urls',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ url: urlStr }).toString(),
      signal,
    },
    meta,
  )) as { data?: { type?: string; id?: string } };
  const postedData = posted?.data;
  const postedType = postedData?.type ? String(postedData.type) : '';
  const postedId = postedData?.id ? String(postedData.id) : '';
  if (!postedId) {
    const err = new Error('Unexpected VirusTotal response for URL submit') as Error & {
      errorKey?: string;
    };
    err.errorKey = 'errorVtUrlSubmit';
    throw err;
  }
  if (shouldPoll && postedType === 'analysis') {
    const poll = await pollVtAnalysis(postedId, {
      iocKind: 'url',
      signal,
      deadlineAt: opts.deadlineAt != null ? opts.deadlineAt - VT_POLL_MARGIN_MS : undefined,
    });
    if (!poll.ok) {
      throw makeProviderError('VirusTotal analysis still running', 'errorVtAnalysisPending');
    }
  }
  throwIfAborted(signal);
  const fetchId = postedType === 'url' ? postedId : urlToVtId(urlStr);
  return vtFetch(`/urls/${encodeURIComponent(fetchId)}`, { method: 'GET', signal }, meta);
}

/**
 * URL için scanFullUrls ayarını uygular.
 * Fan-out zaten hazırladıysa (settings.scanFullUrls / urlPrepared) ikinci storage okuması yok.
 */
async function resolveDetectedForVt(ctx: LookupContext): Promise<DetectedIoc> {
  if (ctx.detected.kind !== 'url') {
    return ctx.detected;
  }
  const fromSettings = ctx.settings?.scanFullUrls;
  if (typeof fromSettings === 'boolean') {
    return {
      kind: 'url',
      value: prepareUrlForExternalScan(ctx.detected.value, fromSettings),
    };
  }
  // Fan-out resolveDetectedForPeers çıktısı — tekrar storageGet yok
  if (ctx.settings?.urlPrepared === true) {
    return ctx.detected;
  }
  const settingsData = await storageGet([STORAGE_KEYS.scanFullUrls]);
  return {
    kind: 'url',
    value: prepareUrlForExternalScan(
      ctx.detected.value,
      settingsData[STORAGE_KEYS.scanFullUrls] === true,
    ),
  };
}

async function fetchVtByKind(
  detected: DetectedIoc,
  opts: { skipPolling?: boolean; signal?: AbortSignal; deadlineAt?: number } = {},
): Promise<unknown | null> {
  const signal = opts.signal;
  switch (detected.kind) {
    case 'ip':
      return fetchIp(detected.value, signal);
    case 'domain':
      return fetchDomain(detected.value, signal);
    case 'file':
      return fetchFile(detected.value, signal);
    case 'url':
      return fetchUrlObject(detected.value, opts);
    default:
      return null;
  }
}

/**
 * Relationship / MITRE requests. Each waits for its own rate-limiter slot (16 s on the
 * public quota), so they get a budget that ends before the peer deadline: running out
 * of time costs these details, never the verdict.
 */
async function attachVtExtras(
  payload: ScanPayload,
  detected: DetectedIoc,
  data: unknown,
  scanFlags: RuntimeFlags,
  scan?: AbortSignal,
  deadlineAt?: number,
): Promise<void> {
  const budgetAc = new AbortController();
  const timer = deadlineAt != null
    ? setTimeout(
        () => budgetAc.abort(new DOMException('VT extras budget exhausted', 'TimeoutError')),
        Math.max(0, deadlineAt - VT_EXTRAS_MARGIN_MS - Date.now()),
      )
    : undefined;
  const budget = scan ? AbortSignal.any([scan, budgetAc.signal]) : budgetAc.signal;
  const priority = peekThrottlePriority(scan);
  if (priority != null) {
    bindThrottlePriority(budget, priority);
  }
  const signals = { scan, budget };
  try {
    if (scanFlags.relPreview) {
      const secondary = scanFlags.relSecondary ? VT_REL_SECONDARY_BY_KIND[detected.kind] : null;
      const goOn =
        (await attachRelationshipPreview(
          payload, detected, data, VT_REL_PREVIEW_BY_KIND[detected.kind], 'relationshipPreview', signals,
        )) &&
        (!secondary || (await attachRelationshipPreview(
          payload, detected, data, secondary, 'relationshipPreviewSecondary', signals,
        )));
      if (!goOn) {
        return;
      }
    }
    if (scanFlags.mitre && detected.kind === 'file') {
      const file = (data as { data?: { id?: string; attributes?: Record<string, unknown> } })?.data;
      await fetchFileMitreTechniques(payload, file?.attributes, file?.id, signals);
    }
  } finally {
    clearTimeout(timer);
  }
}

async function buildVtDetailPayload(
  detected: DetectedIoc,
  data: unknown,
  opts: {
    skipExtras: boolean;
    scanFlags: RuntimeFlags;
    signal?: AbortSignal;
    deadlineAt?: number;
    onVerdict?: (result: IntegrationLookupResult) => void;
  },
): Promise<{ detail: Record<string, unknown>; level: ThreatLevel }> {
  const { skipExtras, scanFlags, signal, deadlineAt, onVerdict } = opts;
  throwIfAborted(signal);
  const stats = extractStats(data) as VtStats;
  const level = threatLevel(stats);
  const link = guiPermalink(detected.kind, data, detected.value);
  const details = extractIocDetails(detected.kind, data);
  const vtJson = data as {
    data?: { id?: string; type?: string; attributes?: Record<string, unknown> };
  };
  const attrs = vtJson?.data?.attributes;
  const payload: ScanPayload = {
    ok: true,
    ioc: detected.value,
    iocKind: detected.kind,
    stats,
    threatLevel: level,
    threatLevelVt: level,
    permalink: link,
    rawType: vtJson?.data?.type,
    details,
  };
  const vtObjectId = vtJson?.data?.id ? String(vtJson.data.id).trim() : '';
  if (vtObjectId) {
    payload.vtObjectId = vtObjectId;
  }
  enrichScanPayload(payload, detected, data, attrs, scanFlags);

  // The verdict is complete here; everything below only adds detail.
  onVerdict?.(toVtPeerResult(toVtDetail(payload), level));
  if (!skipExtras) {
    await attachVtExtras(payload, detected, data, scanFlags, signal, deadlineAt);
  }
  return { detail: toVtDetail(payload), level };
}

/** VT-only fields of the payload (peer-neutral ones live outside the VT slot). */
function toVtDetail(payload: ScanPayload): Record<string, unknown> {
  const {
    ok: _ok,
    ioc: _ioc,
    iocKind: _iocKind,
    abuseipdb: _abuse,
    usom: _usom,
    threatLevelAbuse: _tba,
    threatLevelUsom: _tbu,
    error: _err,
    errorKey: _ek,
    errorVars: _ev,
    vtUnavailable: _vu,
    customVerdict: _cv,
    queued: _q,
    queueAhead: _qa,
    ...vtDetail
  } = payload as ScanPayload & Record<string, unknown>;

  return vtDetail as Record<string, unknown>;
}

function toVtPeerResult(
  detail: Record<string, unknown>,
  level: ThreatLevel,
): IntegrationLookupResult {
  return {
    integrationId: 'vt',
    status: 'ok',
    data: peerData(detail, { threatLevel: level }),
  };
}

/** VT HTTP 404 / NotFoundError = corpus'ta yok — başarılı boş sonuç (USOM listed:false ile aynı semantik). */
function toVtNotFoundResult(
  e: {
    iocKind?: string;
    errorVars?: Record<string, string | number>;
  },
  fallbackKind = '',
): IntegrationLookupResult {
  const kind = String(e.iocKind || e.errorVars?.kind || fallbackKind || '').trim();
  return {
    integrationId: 'vt',
    status: 'ok',
    data: peerData({
      vtNotFound: true,
      ...(kind ? { vtNotFoundKind: kind } : {}),
    }),
  };
}

function isVtNotFoundError(e: unknown): e is VtApiError {
  if (!e || typeof e !== 'object') {
    return false;
  }
  const err = e as VtApiError & { vtCode?: string; response?: { status?: number } };
  const status = Number(err.vtStatus ?? err.response?.status) || 0;
  if (status > 0) {
    // A known HTTP status is authoritative: a 5xx/403 body mentioning
    // "not found" must stay an error, not become a clean "not in VT" result.
    return status === 404;
  }
  if (err.errorKey === 'errorVtNotFound') {
    return true;
  }
  const code = String(err.vtCode || '').toLowerCase();
  if (code === 'notfounderror' || code === 'not_found') {
    return true;
  }
  const msg = String(err.message || '').toLowerCase();
  return (
    msg.includes('not found') ||
    msg.includes('notfounderror') ||
    /status code 404\b/.test(msg) ||
    /\b404\b/.test(msg)
  );
}

function toVtErrorResult(e: unknown, fallbackKind = ''): IntegrationLookupResult {
  if (isVtNotFoundError(e)) {
    return toVtNotFoundResult(e, fallbackKind);
  }
  const err = e as VtApiError;
  const mapped = toLookupError(e, 'VT lookup failed');
  const status = err.vtStatus != null && Number.isFinite(Number(err.vtStatus)) ? String(err.vtStatus) : '';
  const detail = mapped.error.slice(0, 200);
  return {
    integrationId: 'vt',
    status: 'error',
    error: mapped.error,
    errorKey: mapped.errorKey ?? err.errorKey ?? 'errorVtGeneric',
    errorVars: mapped.errorVars ?? err.errorVars ?? { status: status || '?', detail },
  };
}

/** VT peer lookup — başarıda data = legacy VT alanları (ScanPayload şekli). */
export async function lookupVt(ctx: LookupContext): Promise<IntegrationLookupResult> {
  const vtKey = await getStoredApiKeyState('vt');
  if (vtKey.expired) {
    const ttlData = await storageGet([API_KEY_TTL_DAYS_KEY]);
    const days = normalizeApiKeyTtlDays(ttlData[API_KEY_TTL_DAYS_KEY]);
    return {
      integrationId: 'vt',
      status: 'disabled',
      errorKey: 'errorVtKeyExpired',
      errorVars: { days },
    };
  }
  if (!vtKey.key) {
    return { integrationId: 'vt', status: 'disabled', errorKey: 'errorVtNoKey' };
  }

  try {
    const detected = await resolveDetectedForVt(ctx);
    const signal = ctx.signal;
    throwIfAborted(signal);

    const skipExtras = !!ctx.vt?.skipExtras;
    const scanFlags = resolveScanFlags(ctx);
    const data = await fetchVtByKind(detected, {
      skipPolling: skipExtras || ctx.vt?.skipPolling === true,
      signal,
      deadlineAt: ctx.deadlineAt,
    });
    if (data == null) {
      return { integrationId: 'vt', status: 'skipped' };
    }

    const { detail, level } = await buildVtDetailPayload(detected, data, {
      skipExtras,
      scanFlags,
      signal,
      deadlineAt: ctx.deadlineAt,
      onVerdict: hasExtras(detected, skipExtras, scanFlags) ? ctx.onPartial : undefined,
    });
    return toVtPeerResult(detail, level);
  } catch (e) {
    if (ctx.signal?.aborted) {
      throw e;
    }
    return toVtErrorResult(e, ctx.detected.kind);
  }
}
