// Tüm peer entegrasyon plugin (+ summary) kit kayıtları.
// Summary list SoT: `@/shared/summary/contributors/all` (ALL_SUMMARY).

import { ALL_SUMMARY } from '@/shared/summary/contributors/all';

import { abusePlugin } from './abuse/plugin';
import { abusechPlugins } from './abusech/plugin';
import { usomPlugin } from './usom/plugin';
import { vtPlugin } from './vt/plugin';
import { urlscanPlugin } from './urlscan/plugin';
import { keylessPlugins } from './keyless/plugin';
import { otxPlugin } from './otx/plugin';
import { getPlugins } from './registry';
import { registerIntegrationKit } from './register-kit';

const summaryById = new Map(ALL_SUMMARY.map((contributor) => [contributor.id, contributor]));

function summaryFor(id: string) {
  const summary = summaryById.get(id);
  if (!summary) {
    throw new Error(`ALL_SUMMARY missing contributor for plugin ${id}`);
  }
  return summary;
}

const ALL_KITS = [
  { plugin: otxPlugin, summary: summaryFor('otx') },
  { plugin: vtPlugin, summary: summaryFor('vt') },
  { plugin: abusePlugin, summary: summaryFor('abuse') },
  { plugin: urlscanPlugin, summary: summaryFor('urlscan') },
  { plugin: usomPlugin, summary: summaryFor('usom') },
  ...[...abusechPlugins, ...keylessPlugins].map((plugin) => ({ plugin, summary: summaryFor(plugin.id) })),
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

// Boot: call `ensurePluginsRegistered()` explicitly from background/init (and tests).
// Side-effect auto-register removed (Wave 10 / A11-F2).
