// Options — kurulum checklist banner.
// ADR-012: key presence via HAS_API_KEY (no raw storageGet).

import { sendMessage } from '@/messaging/protocol';
import { storageGet, storageSet } from '@/shared/storage-gateway';
import { OPTIONS_SETUP_DISMISSED_KEY } from '@/shared/storage-keys';

import { isVtConnectionOk } from './integration-status';
import { setActiveIntegrationTab, setActiveOptionsTab } from './tabs';
import { dom } from './state';

export { OPTIONS_SETUP_DISMISSED_KEY };

function stepEl(step: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.setup-step[data-step="${step}"]`);
}

function setStepDone(step: string, done: boolean): void {
  const el = stepEl(step);
  if (!el) {
    return;
  }
  el.classList.toggle('is-done', done);
  const box = el.querySelector('.setup-step-check');
  if (box) {
    box.setAttribute('aria-checked', done ? 'true' : 'false');
  }
}

/** Checklist adımlarını storage ve duruma göre günceller. */
export async function refreshSetupChecklist(): Promise<void> {
  const host = dom.setupChecklist;
  if (!host) {
    return;
  }

  const data = await storageGet([OPTIONS_SETUP_DISMISSED_KEY]);
  if (data[OPTIONS_SETUP_DISMISSED_KEY] === true) {
    host.hidden = true;
    return;
  }

  const [vt, abuse] = await Promise.all([
    sendMessage('HAS_API_KEY', { integrationId: 'vt' }),
    sendMessage('HAS_API_KEY', { integrationId: 'abuse' }),
  ]);
  const hasVtKey = !!vt?.hasKey;
  const hasAbuseKey = !!abuse?.hasKey;
  const vtOk = isVtConnectionOk();

  setStepDone('vt-key', hasVtKey);
  setStepDone('vt-test', vtOk);
  setStepDone('abuse-key', hasAbuseKey);
  setStepDone('presets', vtOk);

  const allCoreDone = hasVtKey && vtOk;
  host.hidden = allCoreDone;
  host.classList.toggle('is-complete', allCoreDone);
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

function scrollToVtPresets(): void {
  setActiveOptionsTab('integrations', true);
  setActiveIntegrationTab('vt', true);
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

  stepEl('vt-key')?.addEventListener('click', scrollToVtKey);
  stepEl('vt-test')?.addEventListener('click', () => {
    scrollToVtKey();
    dom.btnTestApi?.click();
  });
  stepEl('abuse-key')?.addEventListener('click', scrollToAbuseKey);
  stepEl('presets')?.addEventListener('click', scrollToVtPresets);

  void refreshSetupChecklist();
}

export function notifySetupChecklistRefresh(): void {
  void refreshSetupChecklist();
}
