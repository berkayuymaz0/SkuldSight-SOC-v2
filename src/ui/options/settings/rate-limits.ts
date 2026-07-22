// Options ayar formları — catalog tabanlı entegrasyon rate limit ayarları.

import { getCatalogEntry, INTEGRATION_CATALOG } from '@/shared/integrations/catalog';
import {
  clampIntervalMs,
  DEFAULT_RATE_LIMITS,
  INTEGRATION_RATE_LIMITS_KEY,
  INTERVAL_MS_MAX,
  INTERVAL_MS_MIN,
  type IntegrationRateLimitConfig,
} from '@/shared/rate-limits';
import type { IntegrationId, IntegrationRateLimits } from '@/shared/rate-limits';
import { storageSet } from '@/shared/storage-gateway';

import { t } from './shared';

function rateLimitedCatalogIds(): string[] {
  return INTEGRATION_CATALOG.filter((e) => e.rateLimit).map((e) => e.id);
}

function defaultFor(id: string): IntegrationRateLimitConfig {
  const fromCatalog = getCatalogEntry(id)?.rateLimit?.default;
  if (fromCatalog) {
    return fromCatalog;
  }
  return DEFAULT_RATE_LIMITS[id] ?? {
    enabled: true,
    intervalMs: 16_000,
    intervalCap: 1,
  };
}

function rateEls(id: string): {
  enabled: HTMLInputElement | null;
  interval: HTMLInputElement | null;
  label: HTMLSpanElement | null;
} {
  return {
    enabled: document.getElementById(`rate-${id}-enabled`) as HTMLInputElement | null,
    interval: document.getElementById(`rate-${id}-interval`) as HTMLInputElement | null,
    label: document.getElementById(`rate-${id}-interval-label`) as HTMLSpanElement | null,
  };
}

/** Rate limit aralığını izin verilen saniye sınırlarına sıkıştırır. */
function clampIntervalSec(sec: unknown, fallbackMs = 16_000): number {
  const n = Number(sec);
  if (!Number.isFinite(n)) {
    return Math.round(fallbackMs / 1000);
  }
  return Math.min(
    INTERVAL_MS_MAX / 1000,
    Math.max(INTERVAL_MS_MIN / 1000, Math.round(n)),
  );
}

/** Milisaniyeyi form slider'ının saniye değerine çevirir. */
function intervalSecFromMs(ms: number, fallbackMs = 16_000): number {
  return clampIntervalSec(Math.round(ms / 1000), fallbackMs);
}

/** Entegrasyon slider yanındaki saniye etiketini günceller. */
export function updateRateLimitLabel(integration: IntegrationId): void {
  const { interval, label } = rateEls(integration);
  const def = defaultFor(integration);
  const v = clampIntervalSec(interval?.value, def.intervalMs);
  if (label) {
    label.textContent = t('optRateSeconds', { n: v });
  }
}

/** Catalog'daki rate-limit'li entegrasyonların etiketlerini yeniler. */
export function updateAllRateLimitLabels(): void {
  for (const id of rateLimitedCatalogIds()) {
    updateRateLimitLabel(id);
  }
}

/** Kayıtlı rate limit ayarlarını formlara yazar. */
export function setIntegrationRateLimitsToForm(limits: IntegrationRateLimits): void {
  for (const id of rateLimitedCatalogIds()) {
    const def = defaultFor(id);
    const cfg = { ...def, ...limits[id] };
    const els = rateEls(id);
    if (els.enabled) {
      els.enabled.checked = cfg.enabled;
    }
    if (els.interval) {
      els.interval.value = String(intervalSecFromMs(cfg.intervalMs, def.intervalMs));
    }
  }
  updateAllRateLimitLabels();
}

/** Belirli bir entegrasyon formundan rate limit yapılandırmasını okur. */
export function readRateLimitsForIntegration(id: IntegrationId): IntegrationRateLimitConfig {
  const def = defaultFor(id);
  const els = rateEls(id);
  const sec = clampIntervalSec(els.interval?.value, def.intervalMs);
  return {
    enabled: !!els.enabled?.checked,
    intervalMs: clampIntervalMs(sec * 1000),
    intervalCap: def.intervalCap,
  };
}

/** @deprecated Prefer readRateLimitsForIntegration('vt') */
export function readVtRateLimitsFromForm(): IntegrationRateLimitConfig {
  return readRateLimitsForIntegration('vt');
}

/** @deprecated Prefer readRateLimitsForIntegration('abuse') */
export function readAbuseRateLimitsFromForm(): IntegrationRateLimitConfig {
  return readRateLimitsForIntegration('abuse');
}

/** Catalog'daki rate-limit formlarından yapılandırmayı okur. */
export function readIntegrationRateLimitsFromForm(): IntegrationRateLimits {
  const out: IntegrationRateLimits = {};
  for (const id of rateLimitedCatalogIds()) {
    out[id] = readRateLimitsForIntegration(id);
  }
  return out;
}

/** Mevcut limitlerle belirli bir entegrasyon form değerini birleştirir. */
export function mergeIntegrationRateLimits(
  current: IntegrationRateLimits,
  id: string,
  cfg: IntegrationRateLimitConfig,
): IntegrationRateLimits {
  return { ...current, [id]: cfg };
}

/** @deprecated Prefer mergeIntegrationRateLimits(current, 'vt', cfg) */
export function mergeVtRateLimits(
  current: IntegrationRateLimits,
  vt: IntegrationRateLimits['vt'],
): IntegrationRateLimits {
  return mergeIntegrationRateLimits(current, 'vt', vt ?? defaultFor('vt'));
}

/** @deprecated Prefer mergeIntegrationRateLimits(current, 'abuse', cfg) */
export function mergeAbuseRateLimits(
  current: IntegrationRateLimits,
  abuse: IntegrationRateLimits['abuse'],
): IntegrationRateLimits {
  return mergeIntegrationRateLimits(current, 'abuse', abuse ?? defaultFor('abuse'));
}

/** @deprecated Prefer mergeIntegrationRateLimits(current, 'usom', cfg) */
export function mergeUsomRateLimits(
  current: IntegrationRateLimits,
  usom: IntegrationRateLimits['usom'],
): IntegrationRateLimits {
  return mergeIntegrationRateLimits(current, 'usom', usom ?? defaultFor('usom'));
}

/** @deprecated Prefer readRateLimitsForIntegration('usom') */
export function readUsomRateLimitsFromForm(): IntegrationRateLimitConfig {
  return readRateLimitsForIntegration('usom');
}

/** Rate limit yapılandırmasını storage'a yazar. */
export async function saveIntegrationRateLimits(limits: IntegrationRateLimits): Promise<void> {
  await storageSet({ [INTEGRATION_RATE_LIMITS_KEY]: limits });
}
