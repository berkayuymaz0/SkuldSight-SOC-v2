// Peer entegrasyon registry — self-register + sorgulama.

import type { IntegrationPlugin } from './types';

const plugins = new Map<string, IntegrationPlugin>();

export type PluginTimingPhase = 'sync' | 'async' | 'all';

export function registerPlugin(plugin: IntegrationPlugin): void {
  if (plugins.has(plugin.id)) {
    throw new Error(`Integration already registered: ${plugin.id}`);
  }
  plugins.set(plugin.id, plugin);
}

export function getPlugin(id: string): IntegrationPlugin | undefined {
  return plugins.get(id);
}

export function getPlugins(): IntegrationPlugin[] {
  return [...plugins.values()];
}

function timingAllowed(timing: string, phase: PluginTimingPhase): boolean {
  if (phase === 'all') {
    return true;
  }
  if (phase === 'async') {
    // Phase B: yalnız async — either çift çağrı riskini önler
    return timing === 'async';
  }
  return timing === 'sync' || timing === 'either';
}

/** IoC kind (+ opsiyonel faz) için uygun plugin listesi. */
export function getPluginsForKind(
  iocKind: string,
  opts?: { phase?: PluginTimingPhase },
): IntegrationPlugin[] {
  const phase: PluginTimingPhase = opts?.phase ?? 'all';
  return getPlugins().filter((p) => {
    if (!(p.capabilities.iocKinds as string[]).includes(iocKind)) {
      return false;
    }
    return timingAllowed(p.capabilities.timing, phase);
  });
}

export function resetPluginRegistryForTests(): void {
  plugins.clear();
}
