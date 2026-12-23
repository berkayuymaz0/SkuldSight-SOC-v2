// Named scan policies — call-site boolean soups yerine isimlendirilmiş preset'ler.

/** streaming: phase=all; sync-only: Phase A only (skipAsyncPeers). */
export type ScanPhaseMode = 'streaming' | 'sync-only';

export interface ScanPolicy {
  phaseMode: ScanPhaseMode;
  bypassCache?: boolean;
  /**
   * Skip provider-health circuit breaker (degraded peers).
   * Independent of bypassCache — BatchFast bypasses IOC cache but still honors health.
   */
  ignoreProviderHealth?: boolean;
  skipAsyncPeers?: boolean;
  skipPersist?: boolean;
  skipExtras?: boolean;
  skipRecent?: boolean;
  skipAnalytics?: boolean;
  skipPolling?: boolean;
  stripNoise?: boolean;
  useBatchQueue?: boolean;
}

/**
 * Popup Search — her zaman taze sonuç; streaming; history persist final'da.
 */
export const PopupLive: ScanPolicy = {
  phaseMode: 'streaming',
  bypassCache: true,
  ignoreProviderHealth: true,
  skipPersist: false,
};

/**
 * Content inline — cache kullanır; forceRefresh çağıran tarafında override.
 */
export const ContentCached: ScanPolicy = {
  phaseMode: 'streaming',
  bypassCache: false,
  ignoreProviderHealth: false,
  skipPersist: false,
};

/**
 * Batch satır taraması — streaming core + skipAsyncPeers (USOM skip via skip ids).
 * Extras/recent yok; analytics batch tarafında. VT poll yok (skipPolling) — hang budget = PEER.
 * Cache bypass only — degraded peers still short-circuit (ignoreProviderHealth false).
 */
export const BatchFast: ScanPolicy = {
  phaseMode: 'streaming',
  bypassCache: true,
  ignoreProviderHealth: false,
  skipExtras: true,
  skipRecent: true,
  skipAnalytics: true,
  skipAsyncPeers: true,
  skipPolling: true,
  useBatchQueue: true,
};

/**
 * Context-menu seçim taraması — streaming full peers; taze sonuç.
 */
export const ContextFull: ScanPolicy = {
  phaseMode: 'streaming',
  bypassCache: true,
  ignoreProviderHealth: true,
  stripNoise: true,
};

/**
 * VT reanalyze sonrası yeniden tarama — çağıran yalnız VT'yi bırakır (Phase B yok).
 */
export const ReanalyzeSyncOnly: ScanPolicy = {
  phaseMode: 'sync-only',
  skipExtras: false,
  skipPolling: true,
  skipAsyncPeers: true,
  bypassCache: true,
  ignoreProviderHealth: true,
};

/** Popup vs content live port: ContentCached + isteğe bağlı forceRefresh. */
export function resolveLiveScanPolicy(
  fromContent: boolean,
  forceRefresh = false,
): ScanPolicy {
  if (!fromContent) {
    return { ...PopupLive };
  }
  return {
    ...ContentCached,
    bypassCache: forceRefresh || ContentCached.bypassCache === true,
    ignoreProviderHealth: forceRefresh || ContentCached.ignoreProviderHealth === true,
  };
}

/** Policy alanlarını orchestrator / side-effect option bag'ine yayar. */
export function policyToOptions(policy: ScanPolicy): {
  bypassCache?: boolean;
  ignoreProviderHealth?: boolean;
  skipAsyncPeers?: boolean;
  skipPersist?: boolean;
  skipExtras?: boolean;
  skipRecent?: boolean;
  skipAnalytics?: boolean;
  skipPolling?: boolean;
  stripNoise?: boolean;
  useBatchQueue?: boolean;
} {
  const skipAsyncPeers =
    policy.skipAsyncPeers === true || policy.phaseMode === 'sync-only';
  return {
    bypassCache: policy.bypassCache,
    ignoreProviderHealth: policy.ignoreProviderHealth,
    skipAsyncPeers,
    skipPersist: policy.skipPersist,
    skipExtras: policy.skipExtras,
    skipRecent: policy.skipRecent,
    skipAnalytics: policy.skipAnalytics,
    skipPolling: policy.skipPolling,
    stripNoise: policy.stripNoise,
    useBatchQueue: policy.useBatchQueue,
  };
}
