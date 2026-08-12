// Options — kurulum checklist banner.
// ADR-012: key presence via HAS_API_KEY (no raw storageGet).

import { sendMessage } from '@/messaging/protocol';
import { storageGet, storageSet } from '@/shared/storage-gateway';
import {
  OPTIONS_SETUP_DISMISSED_KEY,
  OPTIONS_SETUP_PRESETS_VISITED_KEY,
} from '@/shared/storage-keys';

import { loadIntegrationEnabledMap } from './integrations';
import { isVtConnectionOk } from './integration-status';
import { setActiveIntegrationTab, setActiveOptionsTab } from './tabs';
import { dom } from './state';

export { OPTIONS_SETUP_DISMISSED_KEY };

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

  const [vt, abuse, enabledMap] = await Promise.all([
    sendMessage('HAS_API_KEY', { integrationId: 'vt' }),
    sendMessage('HAS_API_KEY', { integrationId: 'abuse' }),
    loadIntegrationEnabledMap(),
  ]);
  const hasVtKey = !!vt?.hasKey;
  const hasAbuseKey = !!abuse?.hasKey;
  const vtOk = isVtConnectionOk();
  const usomEnabled = enabledMap.usom !== false;
  const presetsVisited = data[OPTIONS_SETUP_PRESETS_VISITED_KEY] === true;

  setStepDone('vt-key', hasVtKey);
  setStepDone('vt-test', vtOk);
  setStepDone('abuse-key', hasAbuseKey);
  setStepDone('usom-enable', usomEnabled);
  setStepDone('presets', presetsVisited);

  const allCoreDone = hasVtKey && vtOk;
  host.hidden = allCoreDone;
  host.classList.toggle('is-complete', allCoreDone);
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
  stepButton('presets')?.addEventListener('click', scrollToVtPresets);

  void refreshSetupChecklist();
}

export function notifySetupChecklistRefresh(): void {
  void refreshSetupChecklist();
}
