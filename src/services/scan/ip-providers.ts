// IP taramalarında VirusTotal ve AbuseIPDB sağlayıcılarını bağımsız sorgular.

import { assertPublicRoutableIp, type DetectedIoc } from '@/core/ioc/detect';
import {
  enrichAbuseForIp,
  hasAbuseApiKey,
  mergeAbuseIntoIpPayload,
  type AbuseEnrichmentResult,
  type AbuseIpPayload,
} from '@/services/integrations/abuse';
import {
  extractStats,
  guiPermalink,
  hasVtApiKey,
  vtFetch,
  type ScanPayload,
  type VtApiError,
} from '@/services/integrations/vt';
import { presetToAbuseFlags, type ScanPresetKind } from '@/shared/presets';

import { loadScanPresetProfile, wireCustomVerdict } from './presets-runtime';

export interface ProviderError extends Error {
  errorKey?: string;
  errorVars?: Record<string, string>;
}

export interface IpProviderData {
  vtData: unknown;
  vtError: VtApiError | null;
  abuseEnrichment: AbuseEnrichmentResult | null;
}

export interface IpScanOptions {
  includeAbuse?: boolean;
  skipExtras?: boolean;
  signal?: AbortSignal;
}

// VirusTotal IP adresi raporunu çeker.
export async function fetchIp(ip: string, signal?: AbortSignal): Promise<unknown> {
  return vtFetch(
    `/ip_addresses/${encodeURIComponent(ip)}`,
    { method: 'GET', signal },
    { iocKind: 'ip' },
  );
}

// IP taramaları için AbuseIPDB sorgu bayraklarını preset'ten çözümler.
async function resolveAbuseFlagsForIp(profile?: ScanPresetKind | null) {
  const prof = profile ?? (await loadScanPresetProfile('ip'));
  return presetToAbuseFlags(prof);
}

/**
 * IP lookups can be served by VirusTotal and/or AbuseIPDB. Each provider is
 * queried independently so a missing key or a failure in one never blocks the
 * other — and additional providers can be wired in the same way later.
 */
// IP taramasında VT ve AbuseIPDB'yi bağımsız sorgular; birinin hatası diğerini engellemez.
export async function gatherIpProviderData(
  detected: DetectedIoc,
  opts: IpScanOptions,
  presetProfile: ScanPresetKind | null,
): Promise<IpProviderData> {
  assertPublicRoutableIp(detected.value);
  const includeAbuse = opts.includeAbuse !== false;
  const vtAvailable = await hasVtApiKey();
  const abuseAvailable = includeAbuse ? await hasAbuseApiKey() : false;

  if (!vtAvailable && !abuseAvailable) {
    const err = new Error(
      includeAbuse
        ? 'No API key configured. Add a VirusTotal or AbuseIPDB key in options.'
        : 'Configure your VirusTotal API key in extension options.',
    ) as ProviderError;
    err.errorKey = includeAbuse ? 'errorNoProvider' : 'errorVtNoKey';
    err.errorVars = {};
    throw err;
  }

  const out: IpProviderData = {
    vtData: null,
    vtError: null,
    abuseEnrichment: null,
  };
  const tasks: Promise<void>[] = [];

  if (vtAvailable) {
    tasks.push(
      fetchIp(detected.value, opts.signal).then(
        (d) => {
          out.vtData = d;
        },
        (e) => {
          if ((e as Error)?.name === 'AbortError' || opts.signal?.aborted) {
            throw e;
          }
          out.vtError = e as VtApiError;
        },
      ),
    );
  }

  if (abuseAvailable) {
    const abuseFlags = await resolveAbuseFlagsForIp(presetProfile);
    tasks.push(
      enrichAbuseForIp(detected.value, { abuseFlags, signal: opts.signal }).then(
        (a) => {
          out.abuseEnrichment = a;
        },
        (e) => {
          if ((e as Error)?.name === 'AbortError' || opts.signal?.aborted) {
            throw e;
          }
          out.abuseEnrichment = {
            ok: false,
            error: e instanceof Error ? e.message : 'AbuseIPDB request failed',
          };
        },
      ),
    );
  } else if (includeAbuse) {
    out.abuseEnrichment = { ok: false, error: 'not_configured' };
  }

  await Promise.all(tasks);

  if (vtAvailable && !abuseAvailable && !out.vtData) {
    throw out.vtError ?? new Error('VirusTotal request failed');
  }

  return out;
}

// VT anahtarı yokken yalnızca AbuseIPDB verisiyle IP ScanPayload oluşturur.
export function buildAbuseOnlyIpPayload(
  detected: DetectedIoc,
  abuse: AbuseEnrichmentResult | null,
  vtError: VtApiError | null,
  heimdallEnabled = false,
): ScanPayload {
  const stats = extractStats(null);
  const payload: ScanPayload = {
    ok: true,
    ioc: detected.value,
    iocKind: 'ip',
    stats,
    threatLevel: 'clean',
    permalink: (abuse && abuse.ok === true && abuse.abuseLink) || guiPermalink('ip', null, detected.value),
    rawType: 'ip_address',
    details: [],
    vtUnavailable: true,
    hero: { subtitle: '', iocDisplay: detected.value, tagChips: [], chips: [] },
  };
  if (vtError?.errorKey) {
    payload.vtErrorKey = String(vtError.errorKey);
  }
  mergeAbuseIntoIpPayload(payload as AbuseIpPayload, abuse);
  (payload as { threatLevelVt?: string }).threatLevelVt = 'unknown';
  wireCustomVerdict(payload, stats, abuse, null, heimdallEnabled);
  return payload;
}
