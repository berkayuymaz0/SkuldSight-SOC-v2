// ScanPolicy named presets.

import { describe, expect, it } from 'vitest';

import {
  BatchFast,
  ContentCached,
  ContextFull,
  PopupLive,
  ReanalyzeSyncOnly,
  policyToOptions,
  resolveLiveScanPolicy,
} from './policy';

describe('scan policy', () => {
  it('resolveLiveScanPolicy picks PopupLive vs ContentCached', () => {
    expect(resolveLiveScanPolicy(false).bypassCache).toBe(true);
    expect(resolveLiveScanPolicy(true).bypassCache).toBe(false);
    expect(resolveLiveScanPolicy(true, true).bypassCache).toBe(true);
    expect(resolveLiveScanPolicy(true, true).ignoreProviderHealth).toBe(true);
  });

  it('policyToOptions maps sync-only to skipAsyncPeers', () => {
    expect(policyToOptions(BatchFast).skipAsyncPeers).toBe(false);
    expect(policyToOptions(ReanalyzeSyncOnly).skipAsyncPeers).toBe(true);
    expect(policyToOptions(ContextFull).skipAsyncPeers).toBe(false);
    expect(policyToOptions(PopupLive).skipAsyncPeers).toBe(false);
  });

  it('named presets encode expected flags', () => {
    expect(PopupLive.phaseMode).toBe('streaming');
    expect(ContentCached.phaseMode).toBe('streaming');
    expect(BatchFast.phaseMode).toBe('streaming');
    expect(ContextFull.phaseMode).toBe('streaming');
    expect(BatchFast.skipExtras).toBe(true);
    expect(BatchFast.skipPolling).toBe(true);
    expect(policyToOptions(BatchFast).skipPolling).toBe(true);
    expect(ContextFull.stripNoise).toBe(true);
    // Batch bypasses IOC cache but still honors provider-health.
    expect(BatchFast.bypassCache).toBe(true);
    expect(BatchFast.ignoreProviderHealth).toBe(false);
    expect(policyToOptions(BatchFast).ignoreProviderHealth).toBe(false);
    expect(PopupLive.ignoreProviderHealth).toBe(true);
    expect(ContextFull.ignoreProviderHealth).toBe(true);
    expect(resolveLiveScanPolicy(false).ignoreProviderHealth).toBe(true);
    expect(resolveLiveScanPolicy(true).ignoreProviderHealth).toBe(false);
  });
});
