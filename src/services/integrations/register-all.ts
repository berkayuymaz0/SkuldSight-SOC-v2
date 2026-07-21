// Tüm peer entegrasyon plugin'lerini kaydeder (side-effect + ensure seam).

import { abusePlugin } from './abuse/plugin';
import { usomPlugin } from './usom/plugin';
import { vtPlugin } from './vt/plugin';
import { getPlugins } from './registry';
import { registerIntegrationKit } from './register-kit';

const ALL_PLUGINS = [vtPlugin, abusePlugin, usomPlugin] as const;

let registered = false;

/** Idempotent — safe after resetPluginRegistryForTests. */
export function ensurePluginsRegistered(): void {
  if (registered && getPlugins().length >= ALL_PLUGINS.length) {
    return;
  }
  for (const plugin of ALL_PLUGINS) {
    registerIntegrationKit(plugin);
  }
  registered = true;
}

/** Test: allow ensurePluginsRegistered to run again after registry reset. */
export function resetPluginRegistrationFlagForTests(): void {
  registered = false;
}

// Boot: plugins self-register via their module side effects; mark ensured.
ensurePluginsRegistered();
