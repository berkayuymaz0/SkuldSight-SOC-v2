// Options ayar formları — VT/Abuse entegrasyon rate limit ayarları.

import {
  clampIntervalMs,
  DEFAULT_RATE_LIMITS,
  INTEGRATION_RATE_LIMITS_KEY,
  INTERVAL_MS_MAX,
  INTERVAL_MS_MIN,
} from '@/shared/rate-limits';
import type { IntegrationId, IntegrationRateLimits } from '@/shared/rate-limits';
import { storageSet } from '@/shared/storage-gateway';

import { dom } from '../state';
import { t } from './shared';

/** Rate limit aralığını izin verilen saniye sınırlarına sıkıştırır. */
function clampIntervalSec(sec: unknown): number {
  const n = Number(sec);
  if (!Number.isFinite(n)) {
    return Math.round(DEFAULT_RATE_LIMITS.vt.intervalMs / 1000);
  }
  return Math.min(
    INTERVAL_MS_MAX / 1000,
    Math.max(INTERVAL_MS_MIN / 1000, Math.round(n)),
  );
}
/** Milisaniyeyi form slider'ının saniye değerine çevirir. */
function intervalSecFromMs(ms: number): number {
  return clampIntervalSec(Math.round(ms / 1000));
}
/** VT veya Abuse slider yanındaki saniye etiketini günceller. */
export function updateRateLimitLabel(integration: IntegrationId): void {
  const slider = integration === 'vt' ? dom.rateVtInterval : dom.rateAbuseInterval;
  const label = integration === 'vt' ? dom.rateVtIntervalLabel : dom.rateAbuseIntervalLabel;
  const v = clampIntervalSec(slider?.value);
  if (label) {
    label.textContent = t('optRateSeconds', { n: v });
  }
}
/** Her iki entegrasyonun rate limit etiketlerini yeniler. */
export function updateAllRateLimitLabels(): void {
  updateRateLimitLabel('vt');
  updateRateLimitLabel('abuse');
}
/** Kayıtlı rate limit ayarlarını davranış formuna yazar. */
export function setIntegrationRateLimitsToForm(limits: IntegrationRateLimits): void {
  const merged = {
    vt: { ...DEFAULT_RATE_LIMITS.vt, ...limits.vt },
    abuse: { ...DEFAULT_RATE_LIMITS.abuse, ...limits.abuse },
  };
  if (dom.rateVtEnabled) {
    dom.rateVtEnabled.checked = merged.vt.enabled !== false;
  }
  if (dom.rateVtInterval) {
    dom.rateVtInterval.value = String(intervalSecFromMs(merged.vt.intervalMs));
  }
  if (dom.rateAbuseEnabled) {
    dom.rateAbuseEnabled.checked = merged.abuse.enabled === true;
  }
  if (dom.rateAbuseInterval) {
    dom.rateAbuseInterval.value = String(intervalSecFromMs(merged.abuse.intervalMs));
  }
  updateAllRateLimitLabels();
}
/** Davranış formundan VT/Abuse rate limit yapılandırmasını okur. */
export function readIntegrationRateLimitsFromForm(): IntegrationRateLimits {
  const vtSec = clampIntervalSec(dom.rateVtInterval?.value);
  const abuseSec = clampIntervalSec(dom.rateAbuseInterval?.value);
  return {
    vt: {
      enabled: dom.rateVtEnabled?.checked !== false,
      intervalMs: clampIntervalMs(vtSec * 1000),
      intervalCap: DEFAULT_RATE_LIMITS.vt.intervalCap,
    },
    abuse: {
      enabled: dom.rateAbuseEnabled?.checked === true,
      intervalMs: clampIntervalMs(abuseSec * 1000),
      intervalCap: DEFAULT_RATE_LIMITS.abuse.intervalCap,
    },
  };
}
/** Rate limit yapılandırmasını storage'a yazar. */
export async function saveIntegrationRateLimits(limits: IntegrationRateLimits): Promise<void> {
  await storageSet({ [INTEGRATION_RATE_LIMITS_KEY]: limits });
}
