// Options entegrasyon enable — her peer sekmesinde, form kaydı ile.

import {
  INTEGRATION_CATALOG,
  INTEGRATION_ENABLED_KEY,
  INTEGRATION_ENABLED_KEY_LEGACY,
  normalizeIntegrationEnabledMap,
  resolveIntegrationEnabledRaw,
  type IntegrationCatalogEntry,
} from '@/shared/integrations/catalog';
import { storageGet, storageSet, storageRemove } from '@/shared/storage-gateway';

/** DOM'da paneli olan entegrasyon sekmeleri. */
export function optionsIntegrationEntries(): IntegrationCatalogEntry[] {
  return INTEGRATION_CATALOG.filter((e) => {
    if (!e.optionsTabId) {
      return false;
    }
    return !!document.getElementById(`panel-integration-${e.optionsTabId}`);
  });
}

export function optionsIntegrationTabIds(): string[] {
  return [...new Set(optionsIntegrationEntries().map((e) => e.optionsTabId!))];
}

export function integrationEnabledInputId(id: string): string {
  return `integration-enabled-${id}`;
}

export async function loadIntegrationEnabledMap(): Promise<Record<string, boolean>> {
  const data = await storageGet([INTEGRATION_ENABLED_KEY, INTEGRATION_ENABLED_KEY_LEGACY]);
  return normalizeIntegrationEnabledMap(resolveIntegrationEnabledRaw(data));
}

export async function saveIntegrationEnabledMap(map: Record<string, boolean>): Promise<void> {
  await storageSet({ [INTEGRATION_ENABLED_KEY]: normalizeIntegrationEnabledMap(map) });
  try {
    await storageRemove(INTEGRATION_ENABLED_KEY_LEGACY);
  } catch {
    // Legacy key may already be gone.
  }
}

/** Form checkbox'ından peer enable durumunu okur (eksikse true). */
export function readEnabledFromForm(id: string): boolean {
  const el = document.getElementById(integrationEnabledInputId(id)) as HTMLInputElement | null;
  return el ? el.checked : true;
}

/** Storage map'ini her sekmedeki enable checkbox'larına yazar. */
export function setIntegrationEnabledToForm(map: Record<string, boolean>): void {
  for (const entry of INTEGRATION_CATALOG) {
    const el = document.getElementById(
      integrationEnabledInputId(entry.id),
    ) as HTMLInputElement | null;
    if (el) {
      el.checked = map[entry.id] !== false;
    }
  }
}

/**
 * Mevcut enable map'ini okuyup tek bir peer bayrağını günceller; yeni map döner
 * (çağıran storageSet ile diğer ayarlarla birlikte yazabilir).
 */
export async function withUpdatedEnabledFlag(
  id: string,
  enabled: boolean,
): Promise<Record<string, boolean>> {
  const map = await loadIntegrationEnabledMap();
  map[id] = enabled;
  return normalizeIntegrationEnabledMap(map);
}
