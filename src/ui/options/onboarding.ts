// Options — kurulum checklist banner.
// ADR-012: key presence via HAS_API_KEY (no raw storageGet).

import { sendMessage } from '@/messaging/protocol';
import { KEYLESS_SOURCES, KEYLESS_TAB_ID } from '@/shared/integrations/keyless';
import { getCatalogEntry } from '@/shared/integrations/catalog';
import { storageGet, storageSet } from '@/shared/storage-gateway';
import {
  OPTIONS_SETUP_DISMISSED_KEY,
  OPTIONS_SETUP_PRESETS_VISITED_KEY,
} from '@/shared/storage-keys';

import { loadIntegrationEnabledMap } from './integrations';
import { setActiveIntegrationTab, setActiveOptionsTab } from './tabs';
import { dom } from './state';

export { OPTIONS_SETUP_DISMISSED_KEY };

/** Sources that wait for the user's consent; the others are on already. */
const ASKING_KEYLESS_IDS = KEYLESS_SOURCES.map(({ id }) => id).filter(
  (id) => getCatalogEntry(id)?.enabledByDefault === false,
);

function stepEl(step: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.setup-step[data-step="${step}"]`);
}

function stepButton(step: string): HTMLButtonElement | null {
  return stepEl(step)?.querySelector<HTMLButtonElement>('.setup-step-btn') ?? null;
}

function setStepDone(step: string, done: boolean): void {
  const el = stepEl(step);
  if (!el) {
    return;
  }
  el.classList.toggle('is-done', done);
}

/** Checklist adımlarını storage ve duruma göre günceller. */
export async function refreshSetupChecklist(): Promise<void> {
  const host = dom.setupChecklist;
  if (!host) {
    return;
  }

  const data = await storageGet([
    OPTIONS_SETUP_DISMISSED_KEY,
    OPTIONS_SETUP_PRESETS_VISITED_KEY,
  ]);
  if (data[OPTIONS_SETUP_DISMISSED_KEY] === true) {
    host.hidden = true;
    return;
  }

  // Key presence decides, not the live test: that answers late, or never when offline.
  const vt = await sendMessage('HAS_API_KEY', { integrationId: 'vt' });
  if (vt?.ok !== true || vt.hasKey) {
    host.hidden = true;
    return;
  }
  const [abuse, enabledMap] = await Promise.all([
    sendMessage('HAS_API_KEY', { integrationId: 'abuse' }),
    loadIntegrationEnabledMap(),
  ]);
  const hasAbuseKey = !!abuse?.hasKey;
  const usomEnabled = enabledMap.usom !== false;
  const keylessEnabled = ASKING_KEYLESS_IDS.some((id) => enabledMap[id] === true);
  const presetsVisited = data[OPTIONS_SETUP_PRESETS_VISITED_KEY] === true;

  setStepDone('vt-key', false);
  setStepDone('vt-test', false);
  setStepDone('abuse-key', hasAbuseKey);
  setStepDone('usom-enable', usomEnabled);
  setStepDone('keyless-enable', keylessEnabled);
  setStepDone('presets', presetsVisited);

  host.hidden = false;
}

async function markPresetsVisited(): Promise<void> {
  await storageSet({ [OPTIONS_SETUP_PRESETS_VISITED_KEY]: true });
  setStepDone('presets', true);
}

function scrollToVtKey(): void {
  setActiveOptionsTab('integrations', true);
  setActiveIntegrationTab('vt', true);
  dom.apiKey?.focus();
}

function scrollToAbuseKey(): void {
  setActiveOptionsTab('integrations', true);
  setActiveIntegrationTab('abuse', true);
  dom.abuseApiKey?.focus();
}

function scrollToUsomSettings(): void {
  setActiveOptionsTab('integrations', true);
  setActiveIntegrationTab('usom', true);
  document.getElementById('integration-enabled-usom')?.focus();
}

function scrollToKeylessSettings(): void {
  setActiveOptionsTab('integrations', true);
  setActiveIntegrationTab(KEYLESS_TAB_ID, true);
  document.getElementById('integration-enabled-internetdb')?.focus();
}

function scrollToVtPresets(): void {
  setActiveOptionsTab('integrations', true);
  setActiveIntegrationTab('vt', true);
  void markPresetsVisited();
  document.getElementById('title-vt-presets')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** Checklist tıklama ve kapatma dinleyicilerini kaydeder. */
export function bindSetupChecklist(): void {
  dom.setupChecklistDismiss?.addEventListener('click', () => {
    void storageSet({ [OPTIONS_SETUP_DISMISSED_KEY]: true }).then(() => {
      if (dom.setupChecklist) {
        dom.setupChecklist.hidden = true;
      }
    });
  });

  stepButton('vt-key')?.addEventListener('click', scrollToVtKey);
  stepButton('vt-test')?.addEventListener('click', () => {
    scrollToVtKey();
    dom.btnTestApi?.click();
  });
  stepButton('abuse-key')?.addEventListener('click', scrollToAbuseKey);
  stepButton('usom-enable')?.addEventListener('click', scrollToUsomSettings);
  stepButton('keyless-enable')?.addEventListener('click', scrollToKeylessSettings);
  stepButton('presets')?.addEventListener('click', scrollToVtPresets);

  notifySetupChecklistRefresh();
}

export function notifySetupChecklistRefresh(): void {
  void refreshSetupChecklist().catch((err) => {
    console.error('[SkuldSight:options:setupChecklist]', err instanceof Error ? err.name : 'Error');
  });
}
