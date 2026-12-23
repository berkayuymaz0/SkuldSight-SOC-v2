// One abuse.ch credential form; sources retain independent enable and pacing settings.
import { confirmKeyRemoval } from '@/ui/options/confirm-dialog';
import { sendMessage } from '@/messaging/protocol';
import { isErrorMessageKey } from '@/i18n/error-keys';
import { ABUSECH_SOURCES, ABUSECH_VAULT_ID, type AbusechSourceId } from '@/shared/integrations/abusech';
import { ABUSECH_API_KEY_SAVED_AT, STORAGE_KEYS } from '@/shared/storage-keys';
import { isFormDirty, resetFormDirtyState, withFormSubmit } from '../../form-dirty';
import { saveIntegrationForm } from '../../settings/integration-form-save';
import { setButtonBusy, showToast, t } from '../../settings/shared';
import { setKeyPlaceholder } from '../../key-visibility';
import { registerStatusRepaint, setAbusechIntegrationHealth, type IntegrationHealth } from '../../integration-status';

function input(): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>('#abusech-api-key');
}

/** What each source line says; `draft` lines are about a typed, unsaved key. */
const sourceStatus = new Map<AbusechSourceId, { key: string; tone: string; draft: boolean }>();

function toneToHealth(tone: string): IntegrationHealth {
  if (tone === 'ok') return 'ok';
  if (tone === 'bad') return 'bad';
  if (tone === 'warn') return 'expired';
  if (tone === 'checking') return 'checking';
  return 'not_configured';
}

const TONE_ORDER = ['ok', 'muted', 'checking', 'warn', 'bad'];

/** The credential is shared: the summary repeats the sources' text unless they differ. */
function hubStatus(): { key: string; tone: string } {
  const rows = [...sourceStatus.values()];
  const tone = rows.reduce(
    (worst, row) => (TONE_ORDER.indexOf(row.tone) > TONE_ORDER.indexOf(worst) ? row.tone : worst),
    'ok',
  );
  const worst = rows.filter((row) => row.tone === tone);
  const key = worst[0]?.key ?? 'optStatusAbusechOptional';
  if (rows.some((row) => row.key !== key)) {
    return { key: tone === 'bad' ? 'optAbusechTestPartial' : key, tone };
  }
  return { key: key === 'optStatusNotConfigured' ? 'optStatusAbusechOptional' : key, tone };
}

function paintLine(node: HTMLElement | null, key: string, tone: string): void {
  if (!node) return;
  node.hidden = false;
  node.className = 'conn-status conn-status-' + tone;
  node.textContent = t(key);
}

function paintStatuses(): void {
  for (const [id, { key, tone }] of sourceStatus) {
    paintLine(document.getElementById(id + '-integration-status'), key, tone);
  }
  const hub = document.getElementById('abusech-integration-status');
  const { key, tone } = hubStatus();
  paintLine(hub, key, tone);
  syncToggle();
}

function status(id: AbusechSourceId, key: string, tone = 'muted', draft = false): void {
  sourceStatus.set(id, { key, tone, draft });
  paintStatuses();
  const hub = document.getElementById('abusech-integration-status');
  if (hub) registerStatusRepaint(hub, paintStatuses);
  if (!draft) setAbusechIntegrationHealth(toneToHealth(hubStatus().tone));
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
  let presence: Awaited<ReturnType<typeof sendMessage<'HAS_API_KEY'>>> | undefined;
  try {
    presence = await sendMessage('HAS_API_KEY', { integrationId: ABUSECH_VAULT_ID });
  } catch (err) {
    console.error('[SkuldSight:options:abusechPresence]', err instanceof Error ? err.name : 'Error');
    for (const { id } of ABUSECH_SOURCES) status(id, 'errorAbusechUnavailable', 'bad');
    return;
  }
  if (!preserveDraft || !field.value.trim()) field.value = '';
  setKeyPlaceholder(field, presence?.hasKey ? 'optApiKeySavedPlaceholder' : 'optAbusechKeyPlaceholder');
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
      status(id, 'popupConnChecking', 'checking', !!override);
      try {
        const result = await sendMessage('TEST_INTEGRATION_CONNECTION', { integrationId: id, ...(override ? { apiKey: override } : {}) });
        const key = result?.ok ? (override ? 'optStatusDraftOk' : 'popupConnOk')
          : result?.error === 'no_api_key' ? 'errorAbusechNoKey'
          : result?.error === 'unauthorized' ? 'errorAbusechUnauthorized'
          : isErrorMessageKey(result?.errorKey) ? result.errorKey!
          : isErrorMessageKey(result?.detail) ? result.detail!
          : 'errorAbusechUnavailable';
        status(id, key, !result?.ok ? 'bad' : override ? 'warn' : 'ok', !!override);
        return result?.ok === true;
      } catch (err) {
        console.error(
          '[SkuldSight:options:abusechTest]',
          err instanceof Error ? err.name : 'Error',
        );
        status(id, 'errorAbusechUnavailable', 'bad', !!override);
        return false;
      }
    })).then(results => {
      const allOk = results.every(Boolean);
      showToast(
        t(allOk ? (override ? 'optStatusDraftOk' : 'popupConnOk') : hubStatus().key),
        !allOk ? 'error' : override ? 'warn' : 'success',
      );
    }).finally(() => setButtonBusy(test, false));
  });

  const clear = document.querySelector<HTMLButtonElement>('#btn-clear-abusech-key');
  clear?.addEventListener('click', async () => {
    if (!(await confirmKeyRemoval('abuse.ch'))) return;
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

  field?.addEventListener('input', () => {
    syncToggle();
    // The tested draft was edited: its result no longer applies.
    if ([...sourceStatus.values()].some((row) => row.draft)) void loadAbusechApiKeys(true);
  });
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
