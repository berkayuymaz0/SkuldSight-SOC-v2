// Tüm peer entegrasyon plugin (+ summary) kit kayıtları.

import { abuseSummaryContributor } from '@/shared/summary/contributors/abuse';
import { usomSummaryContributor } from '@/shared/summary/contributors/usom';
import { vtSummaryContributor } from '@/shared/summary/contributors/vt';

import { abusePlugin } from './abuse/plugin';
import { usomPlugin } from './usom/plugin';
import { vtPlugin } from './vt/plugin';
import { getPlugins } from './registry';
import { registerIntegrationKit } from './register-kit';

const ALL_KITS = [
  { plugin: vtPlugin, summary: vtSummaryContributor },
  { plugin: abusePlugin, summary: abuseSummaryContributor },
  { plugin: usomPlugin, summary: usomSummaryContributor },
] as const;

let registered = false;

/** Idempotent — safe after resetPluginRegistryForTests. */
export function ensurePluginsRegistered(): void {
  if (registered && getPlugins().length >= ALL_KITS.length) {
    return;
  }
  for (const kit of ALL_KITS) {
    registerIntegrationKit(kit);
  }
  registered = true;
}

/** Test: allow ensurePluginsRegistered to run again after registry reset. */
export function resetPluginRegistrationFlagForTests(): void {
  registered = false;
}

// Boot: SW / services entry loads this module once.
ensurePluginsRegistered();
