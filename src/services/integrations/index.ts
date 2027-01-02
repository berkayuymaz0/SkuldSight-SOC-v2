/**
 * `@/services/integrations` public facade — registry + kit registration only.
 * Prefer this over deep `register-all` / `registry` imports from outside services.
 * Peer lookup/parse/client live under per-peer subfolders; plugins register via kits.
 */

export { ensurePluginsRegistered, resetPluginRegistrationFlagForTests } from './register-all';
export { registerIntegrationKit } from './register-kit';
export type { IntegrationKit } from './register-kit';
export { getPlugin, getPlugins, resetPluginRegistryForTests } from './registry';
export type { IntegrationPlugin, LookupContext } from './types';
