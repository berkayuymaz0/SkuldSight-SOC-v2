// SW-serialized integration enable + rate-limit RMW (Options multi-tab safe).

import { enqueueLocalDataWrite } from '@/services/analytics';
import { storageGet, storageRemove, storageSet } from '@/services/storage';
import {
  INTEGRATION_ENABLED_KEY,
  INTEGRATION_ENABLED_KEY_LEGACY,
  normalizeIntegrationEnabledMap,
  resolveIntegrationEnabledRaw,
} from '@/shared/integrations/catalog';
import {
  DEFAULT_RATE_LIMITS,
  INTEGRATION_RATE_LIMITS_KEY,
  type IntegrationRateLimitConfig,
  type IntegrationRateLimits,
} from '@/shared/rate-limits';
import { STORAGE_KEYS } from '@/shared/storage-keys';
import { isVtUsername } from '@/shared/vt-username';

/** Only these chrome.storage.local keys may ride along with SET_INTEGRATION_SETTINGS. */
export const INTEGRATION_SETTINGS_EXTRAS_ALLOWLIST = [
  STORAGE_KEYS.scanFullUrls,
  STORAGE_KEYS.batchUseAbuse,
  STORAGE_KEYS.vtUsername,
] as const;

const EXTRAS_ALLOW = new Set<string>(INTEGRATION_SETTINGS_EXTRAS_ALLOWLIST);

export type SetIntegrationSettingsPatch = {
  integrationId: string;
  rateLimit?: IntegrationRateLimitConfig;
  enabled?: boolean;
  /** Extra chrome.storage.local keys written in the same serialized transaction. */
  extras?: Record<string, unknown>;
};

function mergeLimits(
  current: IntegrationRateLimits,
  id: string,
  next: IntegrationRateLimitConfig,
): IntegrationRateLimits {
  return { ...current, [id]: { ...next } };
}

function filterAllowedExtras(
  extras: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!extras) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(extras)) {
    if (key === STORAGE_KEYS.vtUsername && value !== '' && !isVtUsername(value)) continue;
    if (EXTRAS_ALLOW.has(key)) out[key] = value;
  }
  return out;
}

/**
 * Atomically (SW queue) merge one peer's rate limit + enable flag (+ optional extras).
 */
export async function setIntegrationSettings(
  patch: SetIntegrationSettingsPatch,
): Promise<void> {
  await enqueueLocalDataWrite(async () => {
    const data = await storageGet([
      INTEGRATION_RATE_LIMITS_KEY,
      INTEGRATION_ENABLED_KEY,
      INTEGRATION_ENABLED_KEY_LEGACY,
    ]);
    const current =
      (data[INTEGRATION_RATE_LIMITS_KEY] as IntegrationRateLimits | undefined) ??
      DEFAULT_RATE_LIMITS;
    const limits =
      patch.rateLimit !== undefined
        ? mergeLimits(current, patch.integrationId, patch.rateLimit)
        : current;

    const enabledMap = normalizeIntegrationEnabledMap(resolveIntegrationEnabledRaw(data));
    if (typeof patch.enabled === 'boolean') {
      enabledMap[patch.integrationId] = patch.enabled;
    }

    const allowedExtras = filterAllowedExtras(patch.extras);
    // Rate/enable win over extras — never let allowlisted keys clobber maps.
    const write: Record<string, unknown> = {
      ...allowedExtras,
      [INTEGRATION_RATE_LIMITS_KEY]: limits,
      [INTEGRATION_ENABLED_KEY]: enabledMap,
    };
    await storageSet(write);
    await storageRemove([INTEGRATION_ENABLED_KEY_LEGACY]);
  });
}

/** Bump non-secret epoch so UI can react without reading vault newValue. */
export async function bumpVaultEpoch(): Promise<void> {
  try {
    await storageSet({ [STORAGE_KEYS.vaultEpoch]: Date.now() });
  } catch (err) {
    const { logBackgroundError } = await import('@/shared/log-background-error');
    logBackgroundError('settings:bumpVaultEpoch', err);
  }
}
