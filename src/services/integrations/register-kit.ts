// Thin plugin-kit helper — register plugin (+ optional future summary/card hooks).

import type { IntegrationPlugin } from './types';
import { getPlugin, registerPlugin } from './registry';

/**
 * Idempotent plugin registration for catalog-backed peers.
 * Future: also wires summary contributor / peer card when passed.
 */
export function registerIntegrationKit(plugin: IntegrationPlugin): void {
  if (!getPlugin(plugin.id)) {
    registerPlugin(plugin);
  }
}
