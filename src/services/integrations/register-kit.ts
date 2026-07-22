// Plugin-kit: register plugin (+ optional summary contributor). Peer cards stay UI-side
// (`registerPeerUiKit`) — services must not import `@/ui`.

import type { SummaryContributor } from '@/shared/summary/contributors/registry';
import { registerSummaryContributor } from '@/shared/summary/contributors/registry';

import type { IntegrationPlugin } from './types';
import { getPlugin, registerPlugin } from './registry';

export type IntegrationKit = {
  plugin: IntegrationPlugin;
  /** Copy-summary contributor; also registered via shared `ensureSummaryContributorsRegistered`. */
  summary?: SummaryContributor;
};

function isKit(input: IntegrationPlugin | IntegrationKit): input is IntegrationKit {
  return (
    typeof input === 'object' &&
    input !== null &&
    'plugin' in input &&
    typeof (input as IntegrationKit).plugin === 'object' &&
    (input as IntegrationKit).plugin !== null &&
    'id' in (input as IntegrationKit).plugin
  );
}

/**
 * Idempotent registration for catalog-backed peers.
 * Pass `{ plugin, summary }` from `register-all`; bare `IntegrationPlugin` still works.
 */
export function registerIntegrationKit(input: IntegrationPlugin | IntegrationKit): void {
  const plugin = isKit(input) ? input.plugin : input;
  const summary = isKit(input) ? input.summary : undefined;

  if (!getPlugin(plugin.id)) {
    registerPlugin(plugin);
  }
  if (summary) {
    registerSummaryContributor(summary);
  }
}
