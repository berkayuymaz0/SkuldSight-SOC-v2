// OTX uses the existing SW vault messages and Options form/write queue.
import { sendMessage } from '@/messaging/protocol';
import { isErrorMessageKey } from '@/i18n/error-keys';
import { OTX_API_KEY_SAVED_AT, API_KEY_TTL_DAYS_KEY } from '@/shared/storage-keys';
import { INTEGRATION_ENABLED_KEY, INTEGRATION_ENABLED_KEY_LEGACY } from '@/shared/integrations/catalog';
import { DEFAULT_RATE_LIMITS, INTEGRATION_RATE_LIMITS_KEY } from '@/shared/rate-limits';
import { storageGet, storageSet, storageRemove } from '@/shared/storage-gateway';
import { resetFormDirtyState, withFormSubmit } from '../../form-dirty';
import { enqueueOptionsWrite } from '../../storage-write-queue';
import { readEnabledFromForm, withUpdatedEnabledFlag } from '../enabled';
import { mergeIntegrationRateLimits, readRateLimitsForIntegration } from '../../settings/rate-limits';
import { setButtonBusy, showToast, t } from '../../settings/shared';
import { setOtxIntegrationHealth, type IntegrationHealth } from '../../integration-status';

const input = () => document.querySelector<HTMLInputElement>('#otx-api-key');
let statusRevision = 0;

function toneToHealth(tone: string): IntegrationHealth {
  if (tone === 'ok') return 'ok';
  if (tone === 'bad') return 'bad';
  if (tone === 'warn') return 'expired';
  if (tone === 'checking') return 'checking';
  return 'not_configured';
}

function status(key: string, tone = 'muted'): void {
  statusRevision++;
  const node = document.getElementById('otx-integration-status');
  if (!node) return;
  node.hidden = false;
  node.className = 'conn-status conn-status-' + tone;
  node.textContent = t(key);
  setOtxIntegrationHealth(toneToHealth(tone));
}

function syncToggle(): void {
  const field = input();
  const toggle = document.querySelector<HTMLButtonElement>('#btn-toggle-otx-key');
  if (!field || !toggle) return;
  toggle.disabled = !field.value.trim();
  if (toggle.disabled) field.type = 'password';
  const visible = field.type === 'text';
  toggle.textContent = t(visible ? 'optHideApiKey' : 'optShowApiKey');
  toggle.setAttribute('aria-pressed', String(visible));
}

export async function loadOtxApiKey(preserveDraft = false): Promise<void> {
  const field = input();
  if (!field) return;
  const revision = statusRevision;
  const initialValue = field.value;
  try {
    const presence = await sendMessage('HAS_API_KEY', { integrationId: 'otx' });
    // An old SW can reject a new provider ID without throwing a transport error.
    if (presence?.ok !== true || typeof presence.hasKey !== 'boolean') {
      if (revision === statusRevision) status('errorOtxReloadRequired', 'warn');
      return;
    }
    if (!preserveDraft && field.value === initialValue) field.value = '';
    field.placeholder = t(presence.hasKey ? 'optApiKeySavedPlaceholder' : 'optOtxKeyPlaceholder');
    syncToggle();
    // A delayed presence load must not overwrite a test result or a new draft.
    if (revision === statusRevision) status(field.value.trim() ? 'optOtxKeyDraft'
      : presence.expired ? 'optStatusKeyExpired' : presence.hasKey
        ? 'optStatusConfiguredTestOnDemand' : 'optStatusNotConfigured', presence.expired ? 'warn' : 'muted');
  } catch {
    if (revision === statusRevision) status('errorOtxUnavailable', 'bad');
  }
}

export function bindOtxOptions(): void {
  const field = input();
  const keyForm = document.querySelector<HTMLFormElement>('#otx-key-form');
  keyForm?.addEventListener('submit', event => {
    event.preventDefault();
    const key = field?.value.trim() || '';
    void withFormSubmit('otx-key-form', keyForm.querySelector('button[type="submit"]'), async () => {
      if (key) {
        const saved = await sendMessage('SAVE_API_KEY', { integrationId: 'otx', apiKey: key });
        if (saved?.ok !== true) {
          status('errorOtxReloadRequired', 'warn');
          throw new Error('OTX key save was not acknowledged');
        }
        const presence = await sendMessage('HAS_API_KEY', { integrationId: 'otx' });
        if (presence?.ok !== true || !presence.hasKey) {
          status('errorOtxSaveFailed', 'bad');
          throw new Error('OTX key storage could not be confirmed');
        }
      }
      if (field?.value.trim() === key) field.value = '';
      await loadOtxApiKey(true);
    }, { successToastKey: key ? 'toastSaved' : 'toastApiKeyUnchanged', errToastKey: 'errorOtxSaveFailed', logTag: 'otxKeySave' });
  });
  const test = document.querySelector<HTMLButtonElement>('#btn-test-otx-api');
  test?.addEventListener('click', () => {
    setButtonBusy(test, true);
    status('popupConnChecking', 'checking');
    const override = field?.value.trim();
    void sendMessage('TEST_INTEGRATION_CONNECTION', { integrationId: 'otx', ...(override ? { apiKey: override } : {}) })
      .then(result => {
        const key = result?.ok ? 'popupConnOk'
          : result?.error === 'unknown_integration' || result?.error === 'invalid_payload' ? 'errorOtxReloadRequired'
          : isErrorMessageKey(result?.errorKey) ? result.errorKey!
          : isErrorMessageKey(result?.detail) ? result!.detail! : 'errorOtxUnavailable';
        status(key, result?.ok ? 'ok' : 'bad');
        showToast(t(key), result?.ok ? 'success' : 'error');
      }).catch(() => {
        status('errorOtxUnavailable', 'bad');
        showToast(t('errorOtxUnavailable'), 'error');
      }).finally(() => setButtonBusy(test, false));
  });
  const clear = document.querySelector<HTMLButtonElement>('#btn-clear-otx-key');
  clear?.addEventListener('click', () => {
    setButtonBusy(clear, true);
    void sendMessage('CLEAR_API_KEY', { integrationId: 'otx' }).then(async result => {
      if (result?.ok !== true) {
        status('errorOtxReloadRequired', 'warn');
        throw new Error('OTX key clear was not acknowledged');
      }
      if (field) field.value = '';
      resetFormDirtyState('otx-key-form');
      await loadOtxApiKey(true);
      showToast(t('toastSaved'));
    }).catch(() => showToast(t('toastErrBehaviorSave'), 'error'))
      .finally(() => setButtonBusy(clear, false));
  });
  field?.addEventListener('input', () => {
    syncToggle();
    if (field.value.trim()) status('optOtxKeyDraft');
    else void loadOtxApiKey(true);
  });
  document.getElementById('btn-toggle-otx-key')?.addEventListener('click', () => {
    if (field?.value.trim()) field.type = field.type === 'password' ? 'text' : 'password';
    syncToggle();
  });
  syncToggle();
  const form = document.querySelector<HTMLFormElement>('#otx-integration-form');
  form?.addEventListener('submit', event => {
    event.preventDefault();
    void withFormSubmit(form.id, form.querySelector('button[type="submit"]'), async () => {
      await enqueueOptionsWrite(async () => {
        const data = await storageGet([INTEGRATION_RATE_LIMITS_KEY]);
        const current = data[INTEGRATION_RATE_LIMITS_KEY] as typeof DEFAULT_RATE_LIMITS | undefined;
        const limits = mergeIntegrationRateLimits(current || DEFAULT_RATE_LIMITS, 'otx', readRateLimitsForIntegration('otx'));
        const enabled = await withUpdatedEnabledFlag('otx', readEnabledFromForm('otx'));
        await storageSet({ [INTEGRATION_RATE_LIMITS_KEY]: limits, [INTEGRATION_ENABLED_KEY]: enabled });
        await storageRemove(INTEGRATION_ENABLED_KEY_LEGACY);
      });
    }, { successToastKey: 'toastSaved', errToastKey: 'toastErrBehaviorSave', logTag: 'otxSettingsSave' });
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes[OTX_API_KEY_SAVED_AT] || changes[API_KEY_TTL_DAYS_KEY] || changes.vtUiLang)) {
      void loadOtxApiKey(true);
    }
  });
}
