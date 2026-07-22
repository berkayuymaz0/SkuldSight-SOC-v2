// Integrations public facade — prefer this over deep imports.

export { ensurePluginsRegistered, resetPluginRegistrationFlagForTests } from './register-all';
export { registerIntegrationKit } from './register-kit';
export type { IntegrationKit } from './register-kit';
export { getPlugin, getPlugins, resetPluginRegistryForTests } from './registry';
export type { IntegrationPlugin, LookupContext } from './types';
