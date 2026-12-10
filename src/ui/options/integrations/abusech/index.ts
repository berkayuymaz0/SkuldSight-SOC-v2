// One abuse.ch credential form; sources retain independent enable and pacing settings.
import { sendMessage } from '@/messaging/protocol';
import { isErrorMessageKey } from '@/i18n/error-keys';
import { ABUSECH_SOURCES, ABUSECH_VAULT_ID, type AbusechSourceId } from '@/shared/integrations/abusech';
import { ABUSECH_API_KEY_SAVED_AT, STORAGE_KEYS } from '@/shared/storage-keys';
import { isFormDirty, resetFormDirtyState, withFormSubmit } from '../../form-dirty';
import { saveIntegrationForm } from '../../settings/integration-form-save';
import { setButtonBusy, showToast, t } from '../../settings/shared';
import { setAbusechIntegrationHealth, type IntegrationHealth } from '../../integration-status';

function input(): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>('#abusech-api-key');
}

const abusechToneBySource = new Map<AbusechSourceId, string>();

function toneToHealth(tone: string): IntegrationHealth {
  if (tone === 'ok') return 'ok';
  if (tone === 'bad') return 'bad';
  if (tone === 'warn') return 'expired';
  if (tone === 'checking') return 'checking';
  return 'not_configured';
}

function worstAbusechHealth(): IntegrationHealth {
  const rank: Record<IntegrationHealth, number> = {
    bad: 4,
    expired: 3,
    checking: 2,
    not_configured: 1,
    ok: 0,
  };
  let worst: IntegrationHealth = 'ok';
  for (const tone of abusechToneBySource.values()) {
    const health = toneToHealth(tone);
    if (rank[health] > rank[worst]) {
      worst = health;
    }
  }
  return abusechToneBySource.size === 0 ? 'not_configured' : worst;
}

function syncHubStatus(): void {
  const hub = document.getElementById('abusech-integration-status');
  if (!hub) return;
  const health = worstAbusechHealth();
  const tone =
    health === 'ok'
      ? 'ok'
      : health === 'bad'
        ? 'bad'
        : health === 'expired'
          ? 'warn'
          : health === 'checking'
            ? 'checking'
            : 'muted';
  const key =
    health === 'ok'
      ? 'popupConnOk'
      : health === 'bad'
        ? 'optAbusechTestPartial'
        : health === 'expired'
          ? 'optStatusKeyExpired'
          : health === 'checking'
            ? 'popupConnChecking'
            : 'optStatusAbusechOptional';
  hub.hidden = false;
  hub.className = 'conn-status conn-status-' + tone;
  hub.textContent = t(key);
}

function status(id: AbusechSourceId, key: string, tone = 'muted'): void {
  const node = document.getElementById(id + '-integration-status');
  if (!node) return;
  node.hidden = false;
  node.className = 'conn-status conn-status-' + tone;
  node.textContent = t(key);
  abusechToneBySource.set(id, tone);
  setAbusechIntegrationHealth(worstAbusechHealth());
  syncHubStatus();
}

function syncToggle(): void {
  const field = input();
  const toggle = document.querySelector<HTMLButtonElement>('#btn-toggle-abusech-key');
  if (!field || !toggle) return;
  toggle.disabled = !field.value.trim();
  if (toggle.disabled) field.type = 'password';
  const visible = field.type === 'text';
  toggle.textContent = t(visible ? 'optHideApiKey' : 'optShowApiKey');
  toggle.setAttribute('aria-pressed', String(visible));
}

/** Presence-only; raw shared keys never leave the service worker. */
export async function loadAbusechApiKeys(preserveDraft = false): Promise<void> {
  const field = input();
  if (!field) return;
  const presence = await sendMessage('HAS_API_KEY', { integrationId: ABUSECH_VAULT_ID });
  if (!preserveDraft || !field.value.trim()) field.value = '';
  field.placeholder = t(presence?.hasKey ? 'optApiKeySavedPlaceholder' : 'optAbusechKeyPlaceholder');
  syncToggle();
  for (const { id } of ABUSECH_SOURCES) {
    status(id, presence?.expired ? 'optStatusKeyExpired' : presence?.hasKey
      ? 'optStatusConfiguredTestOnDemand' : 'optStatusNotConfigured', presence?.expired ? 'warn' : 'muted');
  }
}

export function bindAbusechOptions(): void {
  const field = input();
  const keyForm = document.querySelector<HTMLFormElement>('#abusech-key-form');
  keyForm?.addEventListener('submit', event => {
    event.preventDefault();
    const key = field?.value.trim() || '';
    void withFormSubmit('abusech-key-form', keyForm.querySelector('button[type="submit"]'), async () => {
      if (key) await sendMessage('SAVE_API_KEY', { integrationId: ABUSECH_VAULT_ID, apiKey: key });
      if (field) field.value = '';
      await loadAbusechApiKeys(true);
    }, { successToastKey: key ? 'toastSaved' : 'toastApiKeyUnchanged', errToastKey: 'toastErrBehaviorSave', logTag: 'abusechKeySave' });
  });

  const test = document.querySelector<HTMLButtonElement>('#btn-test-abusech-api');
  test?.addEventListener('click', () => {
    setButtonBusy(test, true);
    const override = field?.value.trim();
    // A shared key can have service-specific access failures; report each independently.
    void Promise.all(ABUSECH_SOURCES.map(async ({ id }) => {
      status(id, 'popupConnChecking', 'checking');
      try {
        const result = await sendMessage('TEST_INTEGRATION_CONNECTION', { integrationId: id, ...(override ? { apiKey: override } : {}) });
        const key = result?.ok ? 'popupConnOk'
          : result?.error === 'no_api_key' ? 'errorAbusechNoKey'
          : result?.error === 'unauthorized' ? 'errorAbusechUnauthorized'
          : isErrorMessageKey(result?.errorKey) ? result.errorKey!
          : isErrorMessageKey(result?.detail) ? result.detail!
          : 'errorAbusechUnavailable';
        status(id, key, result?.ok ? 'ok' : 'bad');
        return result?.ok === true;
      } catch (err) {
        console.error(
          '[SkuldSight:options:abusechTest]',
          err instanceof Error ? err.name : 'Error',
        );
        status(id, 'errorAbusechUnavailable', 'bad');
        return false;
      }
    })).then(results => {
      showToast(t(results.every(Boolean) ? 'popupConnOk' : 'optAbusechTestPartial'), results.every(Boolean) ? 'success' : 'error');
    }).finally(() => setButtonBusy(test, false));
  });

  const clear = document.querySelector<HTMLButtonElement>('#btn-clear-abusech-key');
  clear?.addEventListener('click', () => {
    setButtonBusy(clear, true);
    void sendMessage('CLEAR_API_KEY', { integrationId: ABUSECH_VAULT_ID }).then(async () => {
      if (field) field.value = '';
      resetFormDirtyState('abusech-key-form');
      await loadAbusechApiKeys(true);
      showToast(t('toastSaved'));
    }).catch((err) => {
      console.error(
        '[SkuldSight:options:abusechClear]',
        err instanceof Error ? err.name : 'Error',
      );
      showToast(t('toastErrBehaviorSave'), 'error');
    })
      .finally(() => setButtonBusy(clear, false));
  });

  field?.addEventListener('input', syncToggle);
  document.getElementById('btn-toggle-abusech-key')?.addEventListener('click', () => {
    if (field?.value.trim()) field.type = field.type === 'password' ? 'text' : 'password';
    syncToggle();
  });
  syncToggle();

  for (const { id } of ABUSECH_SOURCES) {
    const form = document.querySelector<HTMLFormElement>('#' + id + '-integration-form');
    form?.addEventListener('submit', event => {
      event.preventDefault();
      void withFormSubmit(id + '-integration-form', form.querySelector('button[type="submit"]'), async () => {
        await saveIntegrationForm(id);
      }, { successToastKey: 'toastSaved', errToastKey: 'toastErrSettingsSave', logTag: id + 'SettingsSave' });
    });
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (
      area === 'local' &&
      (changes[ABUSECH_API_KEY_SAVED_AT] || changes[STORAGE_KEYS.vaultEpoch])
    ) {
      void loadAbusechApiKeys(true);
    }
  });
}

export function areAbusechFormsClean(): boolean {
  return ABUSECH_SOURCES.every(({ id }) => !isFormDirty(id + '-integration-form'));
}
