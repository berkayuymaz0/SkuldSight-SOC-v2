// Preset, rate limit, VT/Abuse entegrasyonları ve scoring ile ScanPayload üretir.

import type { DetectedIoc } from '@/core/ioc/detect';
import { detectIoc } from '@/core/ioc/detect';
import {
  mergeAbuseIntoIpPayload,
  type AbuseEnrichmentResult,
  type AbuseIpPayload,
} from '@/services/integrations/abuse';
import {
  extractIocDetails,
  extractStats,
  guiPermalink,
  pollVtAnalysis,
  threatLevel,
  urlToVtId,
  vtFetch,
  type ScanPayload,
  type VtApiError,
} from '@/services/integrations/vt';
import { enqueueScan, queueDepth } from '@/services/rate-limiter/scan-queue';
import { storageGet } from '@/services/storage';
import { normalizeIocInput, STORAGE_KEYS } from '@/shared/core';
import { prepareUrlForExternalScan } from '@/shared/ioc';
import {
  presetToRuntimeFlags,
  type ScanPresetKind,
} from '@/shared/presets';
import { isHeimdallEnabled } from '@/services/settings-heimdall';

import { buildAbuseOnlyIpPayload, gatherIpProviderData } from './ip-providers';
import {
  attachRelationshipPreview,
  enrichScanPayload,
  fetchFileMitreTechniques,
  loadScanPresetProfile,
  VT_REL_PREVIEW_BY_KIND,
  VT_REL_SECONDARY_BY_KIND,
  wireCustomVerdict,
} from './presets-runtime';
import {
  buildScanCacheKey,
  getCachedScanResult,
  setCachedScanResult,
} from './scan-cache';

export interface ScanOptions {
  skipExtras?: boolean;
  skipPolling?: boolean;
  includeAbuse?: boolean;
  stripNoise?: boolean;
}

export interface ScanRunResult extends ScanPayload {
  queued?: boolean;
  queueAhead?: number;
}

interface ProviderError extends Error {
  errorKey?: string;
  errorVars?: Record<string, string>;
}

// VirusTotal domain raporunu çeker.
async function fetchDomain(domain: string): Promise<unknown> {
  return vtFetch(`/domains/${encodeURIComponent(domain)}`, { method: 'GET' }, { iocKind: 'domain' });
}

// VirusTotal dosya hash raporunu çeker.
async function fetchFile(hash: string): Promise<unknown> {
  return vtFetch(`/files/${encodeURIComponent(hash)}`, { method: 'GET' }, { iocKind: 'file' });
}

// URL IoC için VT nesnesini çeker; yoksa gönderir ve gerekirse analiz tamamlanana kadar bekler.
async function fetchUrlObject(
  urlStr: string,
  opts: { skipPolling?: boolean } = {},
): Promise<unknown> {
  const meta = { iocKind: 'url' };
  const shouldPoll = opts.skipPolling !== true;
  const urlId = urlToVtId(urlStr);
  if (urlId) {
    try {
      return await vtFetch(`/urls/${encodeURIComponent(urlId)}`, { method: 'GET' }, meta);
    } catch (e) {
      const err = e as VtApiError;
      if (err.vtStatus !== 404) {
        throw e;
      }
    }
  }
  const posted = (await vtFetch(
    '/urls',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ url: urlStr }).toString(),
    },
    meta,
  )) as { data?: { type?: string; id?: string } };
  const postedData = posted?.data;
  const postedType = postedData?.type ? String(postedData.type) : '';
  const postedId = postedData?.id ? String(postedData.id) : '';
  if (!postedId) {
    const err = new Error('Unexpected VirusTotal response for URL submit') as ProviderError;
    err.errorKey = 'errorVtUrlSubmit';
    err.errorVars = {};
    throw err;
  }
  if (shouldPoll && postedType === 'analysis') {
    await pollVtAnalysis(postedId, { iocKind: 'url' });
  }
  const fetchId = postedType === 'url' ? postedId : urlToVtId(urlStr);
  return vtFetch(`/urls/${encodeURIComponent(fetchId)}`, { method: 'GET' }, meta);
}

async function readHeimdallEnabledFlag(): Promise<boolean> {
  const data = await storageGet([STORAGE_KEYS.heimdallEnabled]);
  return isHeimdallEnabled(data[STORAGE_KEYS.heimdallEnabled]);
}

// Sınıflandırılmış IoC için VT/Abuse sağlayıcılarını preset'e göre çağırır, skorlar ve ScanPayload birleştirir.
export async function scanIoc(detected: DetectedIoc, opts: ScanOptions = {}): Promise<ScanPayload> {
  const settingsData = await storageGet([STORAGE_KEYS.scanFullUrls, STORAGE_KEYS.heimdallEnabled]);
  const heimdallEnabled = isHeimdallEnabled(settingsData[STORAGE_KEYS.heimdallEnabled]);

  if (detected.kind === 'url') {
    detected = {
      kind: detected.kind,
      value: prepareUrlForExternalScan(detected.value, settingsData[STORAGE_KEYS.scanFullUrls] === true),
    };
  }

  const skipExtras = !!opts.skipExtras;
  let presetProfile: ScanPresetKind | null = null;
  let scanFlags;
  if (skipExtras) {
    scanFlags = {
      relPreview: false,
      relSecondary: false,
      engineBreakdown: false,
      mitre: false,
    };
  } else {
    presetProfile = await loadScanPresetProfile(detected.kind);
    scanFlags = presetToRuntimeFlags(presetProfile);
  }

  const cacheKey = buildScanCacheKey(detected, presetProfile, opts, heimdallEnabled);
  const cached = getCachedScanResult(cacheKey);
  if (cached) {
    return cached;
  }

  let data: unknown;
  let abuseEnrichment: AbuseEnrichmentResult | null = null;
  const fetchOpts = { skipPolling: skipExtras || opts.skipPolling === true };

  switch (detected.kind) {
    case 'ip': {
      const ipProviders = await gatherIpProviderData(detected, opts, presetProfile);
      data = ipProviders.vtData;
      abuseEnrichment = ipProviders.abuseEnrichment;
      if (!data) {
        const heimdallForAbuseOnly = await readHeimdallEnabledFlag();
        const abuseOnly = buildAbuseOnlyIpPayload(
          detected,
          abuseEnrichment,
          ipProviders.vtError,
          heimdallForAbuseOnly,
        );
        setCachedScanResult(cacheKey, abuseOnly);
        return abuseOnly;
      }
      break;
    }
    case 'domain':
      data = await fetchDomain(detected.value);
      break;
    case 'file':
      data = await fetchFile(detected.value);
      break;
    case 'url':
      data = await fetchUrlObject(detected.value, fetchOpts);
      break;
    default:
      throw new Error('Unsupported IoC kind');
  }

  const stats = extractStats(data);
  const level = threatLevel(stats);
  const link = guiPermalink(detected.kind, data, detected.value);
  const details = extractIocDetails(detected.kind, data);
  const vtJson = data as { data?: { id?: string; type?: string; attributes?: Record<string, unknown> } };
  const attrs = vtJson?.data?.attributes;
  const payload: ScanPayload = {
    ok: true,
    ioc: detected.value,
    iocKind: detected.kind,
    stats,
    threatLevel: level,
    permalink: link,
    rawType: vtJson?.data?.type,
    details,
  };
  const vtObjectId = vtJson?.data?.id ? String(vtJson.data.id).trim() : '';
  if (vtObjectId) {
    payload.vtObjectId = vtObjectId;
  }
  enrichScanPayload(payload, detected, data, attrs, scanFlags);
  if (detected.kind === 'ip') {
    mergeAbuseIntoIpPayload(payload as AbuseIpPayload, abuseEnrichment);
  }
  const heimdallAtScore = await readHeimdallEnabledFlag();
  wireCustomVerdict(payload, stats, abuseEnrichment, null, heimdallAtScore);

  if (skipExtras) {
    setCachedScanResult(cacheKey, payload);
    return payload;
  }

  if (scanFlags.relPreview) {
    const cfg = VT_REL_PREVIEW_BY_KIND[detected.kind];
    await attachRelationshipPreview(payload, detected, data, cfg, 'relationshipPreview');
    const secCfg = scanFlags.relSecondary ? VT_REL_SECONDARY_BY_KIND[detected.kind] : null;
    if (secCfg) {
      await attachRelationshipPreview(
        payload,
        detected,
        data,
        secCfg,
        'relationshipPreviewSecondary',
      );
    }
  }

  if (scanFlags.mitre && detected.kind === 'file') {
    await fetchFileMitreTechniques(payload, attrs, vtJson?.data?.id);
  }

  setCachedScanResult(cacheKey, payload);
  return payload;
}

// Normalize edilmiş IoC'yi kuyruğa alır, detectIoc + scanIoc pipeline'ını çalıştırır.
export async function runScanPrepared(
  prepared: string,
  scanOpts: ScanOptions = {},
): Promise<ScanRunResult> {
  const detected = detectIoc(prepared);
  if (detected.kind === 'unknown') {
    return {
      ok: false,
      errorKey: 'errorEmptyIoc',
      error: 'Could not classify IoC. Enter a valid IP, domain, URL, or file hash.',
    };
  }

  const queueAhead = queueDepth();
  const payload = await enqueueScan(() => scanIoc(detected, scanOpts));
  const result = {
    ...payload,
    queued: queueAhead > 0,
    queueAhead,
  };
  return result;
}

// Ham kullanıcı girdisini trim/normalize edip runScanPrepared ile tek giriş noktasından tarar.
export async function handleScanInput(raw: string, scanOpts: ScanOptions = {}): Promise<ScanRunResult> {
  const prepared = scanOpts.stripNoise ? normalizeIocInput(raw) : String(raw ?? '').trim();
  return runScanPrepared(prepared, scanOpts);
}
