/** @vitest-environment happy-dom */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n';
import { fakeBrowser } from 'wxt/testing/fake-browser';

const { sendMessage, formSubmit } = vi.hoisted(() => ({ sendMessage: vi.fn(), formSubmit: vi.fn() }));
vi.mock('@/messaging/protocol', () => ({ sendMessage }));
vi.mock('../../form-dirty', () => ({
  isFormDirty: () => false, resetFormDirtyState: vi.fn(),
  withFormSubmit: (...args: unknown[]) => formSubmit(...args),
}));
vi.mock('../../settings/shared', () => ({ t: (key: string) => key, showToast: vi.fn(), setButtonBusy: vi.fn() }));

const { confirmKeyRemoval } = vi.hoisted(() => ({ confirmKeyRemoval: vi.fn(async () => true) }));
vi.mock('@/ui/options/confirm-dialog', () => ({ confirmKeyRemoval }));

import { bindAbusechOptions, loadAbusechApiKeys } from './index';
import { parseOptionsHash } from '../../tabs';
import { optionsIntegrationTabIds } from '../enabled';

const html = readFileSync('src/entrypoints/options/index.html', 'utf8');

describe('abuse.ch Options forms', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    document.body.replaceChildren();
    const template = document.createElement('template');
    template.innerHTML = html;
    document.body.appendChild(template.content.querySelector('#panel-integration-abusech')!.cloneNode(true));
    sendMessage.mockReset();
    sendMessage.mockResolvedValue({ ok: true, hasKey: true, expired: false });
    formSubmit.mockReset();
    formSubmit.mockImplementation((_id: string, _button: unknown, callback: () => Promise<void>) => callback());
    bindAbusechOptions();
  });

  it('loads presence only and leaves password inputs empty', async () => {
    await loadAbusechApiKeys();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith('HAS_API_KEY', { integrationId: 'threatfox' });
    expect(document.querySelector<HTMLInputElement>('#abusech-api-key')?.value).toBe('');
    expect(document.querySelector<HTMLInputElement>('#abusech-api-key')?.placeholder).toBe(t('optApiKeySavedPlaceholder'));
    expect(document.querySelectorAll('input[type="password"]')).toHaveLength(1);
    expect(sendMessage).not.toHaveBeenCalledWith('TEST_INTEGRATION_CONNECTION', expect.anything());
  });

  it('saves a typed key using the existing SW vault protocol', async () => {
    document.querySelector<HTMLInputElement>('#abusech-api-key')!.value = 'draft-secret';
    document.querySelector('#abusech-key-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith('SAVE_API_KEY', { integrationId: 'threatfox', apiKey: 'draft-secret' }));
    await vi.waitFor(() => expect(document.querySelector<HTMLInputElement>('#abusech-api-key')!.value).toBe(''));
    expect(sendMessage.mock.calls.filter(([type]) => type === 'SAVE_API_KEY')).toHaveLength(1);
  });

  it('tests all three APIs from one button and reports failures independently', async () => {
    sendMessage.mockImplementation(async (type, data) => {
      if (type === 'TEST_INTEGRATION_CONNECTION' && data.integrationId === 'urlhaus') throw new Error('offline');
      return { ok: true };
    });
    document.querySelector<HTMLButtonElement>('#btn-test-abusech-api')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#threatfox-integration-status')!.textContent).toBe('popupConnOk');
      expect(document.querySelector('#urlhaus-integration-status')!.textContent).toBe('errorAbusechUnavailable');
      expect(document.querySelector('#malwarebazaar-integration-status')!.textContent).toBe('popupConnOk');
    });
    expect(sendMessage.mock.calls.filter(([type]) => type === 'TEST_INTEGRATION_CONNECTION')).toHaveLength(3);
  });

  it('says in the summary that a saved key is configured', async () => {
    await loadAbusechApiKeys();
    expect(document.querySelector('#abusech-integration-status')!.textContent).toBe('optStatusConfiguredTestOnDemand');
  });

  it('names the shared cause when every source fails and marks a typed key as unsaved', async () => {
    const field = document.querySelector<HTMLInputElement>('#abusech-api-key')!;
    const hub = () => document.querySelector('#abusech-integration-status')!.textContent;
    const click = () => document.querySelector<HTMLButtonElement>('#btn-test-abusech-api')!.click();
    sendMessage.mockResolvedValue({ ok: false, error: 'unauthorized' });
    click();
    await vi.waitFor(() => expect(hub()).toBe('errorAbusechUnauthorized'));
    field.value = 'draft-key';
    sendMessage.mockResolvedValue({ ok: true, hasKey: true });
    click();
    await vi.waitFor(() => expect(hub()).toBe('optStatusDraftOk'));
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(hub()).toBe('optStatusConfiguredTestOnDemand'));
  });

  it('clears the shared credential with a single vault message', async () => {
    document.querySelector<HTMLButtonElement>('#btn-clear-abusech-key')!.click();
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith('CLEAR_API_KEY', { integrationId: 'threatfox' }));
    expect(sendMessage.mock.calls.filter(([type]) => type === 'CLEAR_API_KEY')).toHaveLength(1);
  });

  it('uses one settings tab and redirects legacy source links into it', () => {
    expect(optionsIntegrationTabIds()).toEqual(['abusech']);
    for (const id of ['threatfox', 'urlhaus', 'malwarebazaar']) {
      expect(parseOptionsHash('#integrations/' + id)).toEqual({ tab: 'integrations', integration: 'abusech' });
    }
  });

  it('persists enable and rate settings via SET_INTEGRATION_SETTINGS (SW RMW)', async () => {
    document.querySelector<HTMLInputElement>('#integration-enabled-urlhaus')!.checked = false;
    document.querySelector<HTMLInputElement>('#rate-urlhaus-enabled')!.checked = true;
    document.querySelector<HTMLInputElement>('#rate-urlhaus-interval')!.value = '7';
    document.querySelector('#urlhaus-integration-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith(
        'SET_INTEGRATION_SETTINGS',
        expect.objectContaining({
          integrationId: 'urlhaus',
          enabled: false,
          rateLimit: expect.objectContaining({ enabled: true, intervalMs: 7_000 }),
        }),
      );
    });
  });

  it('keeps the key when the confirmation is declined', async () => {
    confirmKeyRemoval.mockResolvedValueOnce(false);
    document.querySelector<HTMLButtonElement>('#btn-clear-abusech-key')!.click();
    await vi.waitFor(() => expect(confirmKeyRemoval).toHaveBeenCalled());
    await Promise.resolve();
    expect(sendMessage.mock.calls.some(([type]) => type === 'CLEAR_API_KEY')).toBe(false);
  });
});
