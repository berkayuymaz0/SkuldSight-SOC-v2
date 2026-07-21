// Catalog ↔ registry ↔ PEER_TO_FLAT ↔ RETRY_CONFIGS drift fitness.

import { beforeEach, describe, expect, it } from 'vitest';

import { INTEGRATION_CATALOG, INTEGRATION_IDS } from '@/shared/integrations/catalog';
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

  it('every catalog id has PEER_TO_FLAT mapper', () => {
    for (const id of INTEGRATION_IDS) {
      expect(PEER_TO_FLAT[id], `PEER_TO_FLAT missing ${id}`).toBeTypeOf('function');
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
});
