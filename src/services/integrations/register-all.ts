// Tüm peer entegrasyon plugin (+ summary) kit kayıtları.

import { abuseSummaryContributor } from '@/shared/summary/contributors/abuse';
import { usomSummaryContributor } from '@/shared/summary/contributors/usom';
import { vtSummaryContributor } from '@/shared/summary/contributors/vt';
import { urlscanSummaryContributor } from '@/shared/summary/contributors/urlscan';

import { abusePlugin } from './abuse/plugin';
import { abusechPlugins } from './abusech/plugin';
import { abusechSummaryContributors } from '@/shared/summary/contributors/abusech';
import { usomPlugin } from './usom/plugin';
import { vtPlugin } from './vt/plugin';
import { urlscanPlugin } from './urlscan/plugin';
import { otxPlugin } from './otx/plugin';
import { otxSummaryContributor } from '@/shared/summary/contributors/otx';
import { getPlugins } from './registry';
import { registerIntegrationKit } from './register-kit';

const ALL_KITS = [
  { plugin: otxPlugin, summary: otxSummaryContributor },
  { plugin: vtPlugin, summary: vtSummaryContributor },
  { plugin: abusePlugin, summary: abuseSummaryContributor },
  { plugin: urlscanPlugin, summary: urlscanSummaryContributor },
  { plugin: usomPlugin, summary: usomSummaryContributor },
  ...abusechPlugins.map(plugin => ({ plugin, summary: abusechSummaryContributors.find(summary => summary.id === plugin.id)! })),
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
