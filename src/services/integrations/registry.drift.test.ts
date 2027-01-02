// Catalog ↔ registry ↔ PEER_TO_FLAT ↔ RETRY_CONFIGS drift fitness.

import { beforeEach, describe, expect, it } from 'vitest';

import { ABUSECH_SOURCES } from '@/shared/integrations/abusech';
import { INTEGRATION_CATALOG, INTEGRATION_IDS, getCatalogEntry } from '@/shared/integrations/catalog';
import { PEER_TO_FLAT } from '@/shared/scan/peer-to-flat';
import { RETRY_CONFIGS } from '@/services/rate-limiter/configs';
import {
  ensurePluginsRegistered,
  resetPluginRegistrationFlagForTests,
} from './register-all';
import { getPlugins, resetPluginRegistryForTests } from './registry';

describe('integration catalog ↔ registry drift', () => {
  beforeEach(() => {
    resetPluginRegistryForTests();
    resetPluginRegistrationFlagForTests();
    ensurePluginsRegistered();
  });

  it('sorted catalog ids === registered plugin ids', () => {
    const catalogIds = [...INTEGRATION_IDS].sort();
    const pluginIds = getPlugins()
      .map((p) => p.id)
      .sort();
    expect(pluginIds).toEqual(catalogIds);
  });

  it('plugin.toLegacyFields identity with PEER_TO_FLAT[id]', () => {
    for (const plugin of getPlugins()) {
      const flat = PEER_TO_FLAT[plugin.id];
      expect(flat, `PEER_TO_FLAT ${plugin.id}`).toBeTypeOf('function');
      if (plugin.toLegacyFields) {
        expect(plugin.toLegacyFields).toBe(flat);
      }
    }
  });

  it('RETRY_CONFIGS keys ⊇ catalog ids and match catalog.retry', () => {
    for (const entry of INTEGRATION_CATALOG) {
      expect(RETRY_CONFIGS[entry.id], `RETRY_CONFIGS missing ${entry.id}`).toBeDefined();
      if (entry.retry) {
        const cfg = RETRY_CONFIGS[entry.id]!;
        expect(cfg.maxAttempts).toBe(entry.retry.maxAttempts);
        expect(cfg.backoffBaseMs).toBe(entry.retry.backoffBaseMs);
        expect(cfg.backoffMaxMs).toBe(entry.retry.backoffMaxMs);
      }
    }
  });

  it('plugin capabilities.timing matches catalog', () => {
    for (const entry of INTEGRATION_CATALOG) {
      const plugin = getPlugins().find((p) => p.id === entry.id);
      expect(plugin, `plugin ${entry.id}`).toBeDefined();
      expect(plugin!.capabilities.timing).toBe(entry.capabilities.timing);
    }
  });

  it('plugin rateLimit matches catalog when both defined', () => {
    for (const entry of INTEGRATION_CATALOG) {
      const plugin = getPlugins().find((p) => p.id === entry.id);
      expect(plugin, `plugin ${entry.id}`).toBeDefined();
      if (entry.rateLimit?.default && plugin?.rateLimit?.default) {
        expect(plugin.rateLimit.default).toEqual(entry.rateLimit.default);
      }
    }
  });

  it('VAULT_INTEGRATION_IDS === catalog requiresApiKey and storage mapping covers them', async () => {
    const { VAULT_INTEGRATION_IDS } = await import('@/shared/integrations/catalog');
    const { vaultStorageIds } = await import('@/services/storage');
    const fromCatalog = INTEGRATION_CATALOG.filter((e) => e.capabilities.requiresApiKey).map(
      (e) => e.id,
    );
    expect([...VAULT_INTEGRATION_IDS].sort()).toEqual([...fromCatalog].sort());
    expect([...vaultStorageIds()].sort()).toEqual([...fromCatalog].sort());
  });

  it('catalog ids ⊆ summary contributors (kit + UI register-all)', async () => {
    const { getRegisteredSummaryContributors, clearSummaryContributorsForTests } = await import(
      '@/shared/summary/contributors/registry'
    );
    const { ensureSummaryContributorsRegistered, resetSummaryContributorRegistrationForTests } =
      await import('@/shared/summary/contributors/register-all');
    clearSummaryContributorsForTests();
    resetSummaryContributorRegistrationForTests();
    ensureSummaryContributorsRegistered();
    const summaryIds = new Set(getRegisteredSummaryContributors().map((c) => c.id));
    for (const id of INTEGRATION_IDS) {
      expect(summaryIds.has(id), `UI summary contributor missing for ${id}`).toBe(true);
    }
  });

  it('catalog ids ⊆ summary contributors (kit wires summary)', async () => {
    const { getRegisteredSummaryContributors } = await import(
      '@/shared/summary/contributors/registry'
    );
    const summaryIds = new Set(getRegisteredSummaryContributors().map((c) => c.id));
    for (const id of INTEGRATION_IDS) {
      expect(summaryIds.has(id), `summary contributor missing for ${id}`).toBe(true);
    }
  });

  it('ABUSECH_SOURCES matches catalog optionsTabId === abusech', () => {
    const fromCatalog = INTEGRATION_CATALOG.filter((e) => e.optionsTabId === 'abusech');
    expect([...ABUSECH_SOURCES.map((s) => s.id)].sort()).toEqual(
      [...fromCatalog.map((e) => e.id)].sort(),
    );
    for (const source of ABUSECH_SOURCES) {
      const entry = getCatalogEntry(source.id)!;
      expect(entry.optionsTabId).toBe('abusech');
      expect([...source.kinds]).toEqual([...entry.capabilities.iocKinds]);
      expect(source.order).toBe(entry.resultCardOrder);
      expect(source.labelKey).toBe(entry.displayNameKey);
    }
  });

  it('urlscan SUPPORTED_KINDS matches catalog iocKinds', () => {
    const kinds = getCatalogEntry('urlscan')!.capabilities.iocKinds;
    expect([...kinds].sort()).toEqual(['domain', 'ip', 'url'].sort());
  });
});
