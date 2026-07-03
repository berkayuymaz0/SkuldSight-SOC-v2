// Scan orchestrator birim testleri — VT/Abuse mock ile pipeline doğrulaması.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DetectedIoc } from '@/core/ioc/detect';

const detectIoc = vi.fn<(raw: string) => DetectedIoc>();
const vtFetch = vi.fn();
const storageGet = vi.fn();
const enqueueScan = vi.fn(async <T>(fn: () => Promise<T>) => fn());
const queueDepth = vi.fn(() => 0);
const gatherIpProviderData = vi.fn();
const loadScanPresetProfile = vi.fn();
const enrichScanPayload = vi.fn();
const wireCustomVerdict = vi.fn();

vi.mock('@/core/ioc/detect', () => ({
  detectIoc: (raw: string) => detectIoc(raw),
}));

vi.mock('@/services/integrations/vt', () => ({
  extractStats: () => ({
    malicious: 1,
    suspicious: 0,
    undetected: 70,
    harmless: 0,
    timeout: 0,
    failure: 0,
    confirmedTimeout: 0,
    typeUnsupported: 0,
  }),
  extractIocDetails: () => [],
  guiPermalink: () => 'https://virustotal.com/gui/domain/example.com',
  pollVtAnalysis: vi.fn(),
  threatLevel: () => 'malicious',
  urlToVtId: () => '',
  vtFetch: (...args: unknown[]) => vtFetch(...args),
}));

vi.mock('@/services/storage', () => ({
  storageGet: (...args: unknown[]) => storageGet(...args),
}));

vi.mock('@/services/rate-limiter/scan-queue', () => ({
  enqueueScan: (fn: () => Promise<unknown>) => enqueueScan(fn),
  queueDepth: () => queueDepth(),
}));

vi.mock('./ip-providers', () => ({
  gatherIpProviderData: (...args: unknown[]) => gatherIpProviderData(...args),
  buildAbuseOnlyIpPayload: vi.fn(),
}));

vi.mock('./presets-runtime', () => ({
  attachRelationshipPreview: vi.fn(),
  enrichScanPayload: (...args: unknown[]) => enrichScanPayload(...args),
  fetchFileMitreTechniques: vi.fn(),
  loadScanPresetProfile: (...args: unknown[]) => loadScanPresetProfile(...args),
  VT_REL_PREVIEW_BY_KIND: {},
  VT_REL_SECONDARY_BY_KIND: {},
  wireCustomVerdict: (...args: unknown[]) => wireCustomVerdict(...args),
}));

vi.mock('@/services/feeds/usom-address', () => ({
  lookupUsomForIoc: vi.fn(async () => ({ ok: true, applicable: true, listed: false })),
  mergeUsomIntoScanPayload: vi.fn(),
  usomThreatFromCriticality: vi.fn(() => 'clean'),
}));

import { handleScanInput, runScanPrepared, scanIoc } from './orchestrator';
import { clearScanCache } from './scan-cache';

describe('scan orchestrator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearScanCache();
    storageGet.mockResolvedValue({});
    loadScanPresetProfile.mockResolvedValue('quick');
    vtFetch.mockResolvedValue({
      data: {
        id: 'example.com',
        type: 'domain',
        attributes: {
          last_analysis_stats: { malicious: 1, suspicious: 0, undetected: 70 },
        },
      },
    });
  });

  it('returns classification error for unknown IoC input', async () => {
    detectIoc.mockReturnValue({ kind: 'unknown', value: 'not-an-ioc' });

    const result = await handleScanInput('not-an-ioc');

    expect(result.ok).toBe(false);
    expect(result.error).toContain('Could not classify IoC');
    expect(enqueueScan).not.toHaveBeenCalled();
  });

  it('runs domain scan with skipExtras and skips preset loading', async () => {
    detectIoc.mockReturnValue({ kind: 'domain', value: 'example.com' });

    const result = await runScanPrepared('example.com', { skipExtras: true });

    expect(result.ok).toBe(true);
    expect(result.ioc).toBe('example.com');
    expect(vtFetch).toHaveBeenCalledWith(
      '/domains/example.com',
      { method: 'GET' },
      { iocKind: 'domain' },
    );
    expect(loadScanPresetProfile).not.toHaveBeenCalled();
    expect(enrichScanPayload).toHaveBeenCalled();
    expect(wireCustomVerdict).toHaveBeenCalledWith(expect.anything(), expect.anything(), null, null, false);
  });

  it('does not block scan on USOM lookup', async () => {
    detectIoc.mockReturnValue({ kind: 'domain', value: 'example.com' });
    const { lookupUsomForIoc, mergeUsomIntoScanPayload } = await import('@/services/feeds/usom-address');

    await runScanPrepared('example.com', {});

    expect(lookupUsomForIoc).not.toHaveBeenCalled();
    expect(mergeUsomIntoScanPayload).not.toHaveBeenCalled();
    expect(wireCustomVerdict).toHaveBeenCalledWith(expect.anything(), expect.anything(), null, null, false);
  });

  it('skips USOM lookup when skipExtras is true', async () => {
    detectIoc.mockReturnValue({ kind: 'domain', value: 'example.com' });
    const { lookupUsomForIoc, mergeUsomIntoScanPayload } = await import('@/services/feeds/usom-address');

    await runScanPrepared('example.com', { skipExtras: true });

    expect(lookupUsomForIoc).not.toHaveBeenCalled();
    expect(mergeUsomIntoScanPayload).not.toHaveBeenCalled();
  });

  it('runs domain scan with Heimdall when enabled in storage', async () => {
    detectIoc.mockReturnValue({ kind: 'domain', value: 'example.com' });
    storageGet.mockResolvedValue({ vtHeimdallEnabled: true });

    const result = await runScanPrepared('example.com', { skipExtras: true });

    expect(result.ok).toBe(true);
    expect(wireCustomVerdict).toHaveBeenCalledWith(expect.anything(), expect.anything(), null, null, true);
  });

  it('reports queue metadata when scan queue has pending work', async () => {
    detectIoc.mockReturnValue({ kind: 'domain', value: 'queued.example' });
    queueDepth.mockReturnValue(2);

    const result = await runScanPrepared('queued.example', { skipExtras: true });

    expect(result.queued).toBe(true);
    expect(result.queueAhead).toBe(2);
    expect(enqueueScan).toHaveBeenCalledTimes(1);
  });

  it('scanIoc uses abuse-only fallback when VT data is missing for IP', async () => {
    gatherIpProviderData.mockResolvedValue({
      vtData: null,
      abuseEnrichment: { enabled: true },
      vtError: { errorKey: 'errorVtUnavailable' },
    });

    const { buildAbuseOnlyIpPayload } = await import('./ip-providers');
    vi.mocked(buildAbuseOnlyIpPayload).mockReturnValue({
      ok: true,
      ioc: '8.8.8.8',
      iocKind: 'ip',
      vtUnavailable: true,
    });

    const payload = await scanIoc({ kind: 'ip', value: '8.8.8.8' }, { skipExtras: true });

    expect(buildAbuseOnlyIpPayload).toHaveBeenCalledWith(
      { kind: 'ip', value: '8.8.8.8' },
      { enabled: true },
      { errorKey: 'errorVtUnavailable' },
      false,
    );
    expect(payload.ok).toBe(true);
    expect(payload.vtUnavailable).toBe(true);
  });

  it('passes Heimdall enabled flag to abuse-only IP payload', async () => {
    storageGet.mockResolvedValue({ vtHeimdallEnabled: true });
    gatherIpProviderData.mockResolvedValue({
      vtData: null,
      abuseEnrichment: { ok: true, score: 0 },
      vtError: null,
    });

    const { buildAbuseOnlyIpPayload } = await import('./ip-providers');
    vi.mocked(buildAbuseOnlyIpPayload).mockReturnValue({
      ok: true,
      ioc: '1.1.1.1',
      iocKind: 'ip',
    });

    await scanIoc({ kind: 'ip', value: '1.1.1.1' }, { skipExtras: true });

    expect(buildAbuseOnlyIpPayload).toHaveBeenCalledWith(
      { kind: 'ip', value: '1.1.1.1' },
      { ok: true, score: 0 },
      null,
      true,
    );
  });

  it('treats missing Heimdall storage key as disabled', async () => {
    storageGet.mockResolvedValue({});
    detectIoc.mockReturnValue({ kind: 'domain', value: 'example.com' });

    await runScanPrepared('example.com', { skipExtras: true });

    expect(wireCustomVerdict).toHaveBeenCalledWith(expect.anything(), expect.anything(), null, null, false);
  });
});
