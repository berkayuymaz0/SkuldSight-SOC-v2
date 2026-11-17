/** @vitest-environment happy-dom */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

const { sendMessage, formSubmit, submitFailure } = vi.hoisted(() => ({ sendMessage: vi.fn(), formSubmit: vi.fn(), submitFailure: vi.fn() }));
vi.mock('@/messaging/protocol', () => ({ sendMessage }));
vi.mock('../../form-dirty', () => ({ resetFormDirtyState: vi.fn(), withFormSubmit: (...args: unknown[]) => formSubmit(...args) }));
vi.mock('../../settings/shared', () => ({ t: (key: string) => key, showToast: vi.fn(), setButtonBusy: vi.fn() }));

import { bindOtxOptions, loadOtxApiKey } from './index';
import { INTEGRATION_ENABLED_KEY } from '@/shared/integrations/catalog';
import { INTEGRATION_RATE_LIMITS_KEY } from '@/shared/rate-limits';
import { optionsIntegrationTabIds } from '../enabled';

const html = readFileSync('src/entrypoints/options/index.html', 'utf8');

describe('OTX Options forms', () => {
  beforeEach(() => {
    fakeBrowser.reset(); document.body.replaceChildren();
    const template = document.createElement('template'); template.innerHTML = html;
    document.body.appendChild(template.content.querySelector('#panel-integration-otx')!.cloneNode(true));
    sendMessage.mockReset(); sendMessage.mockResolvedValue({ ok: true, hasKey: true, expired: false });
    formSubmit.mockReset();
    submitFailure.mockReset();
    formSubmit.mockImplementation((_id: string, _button: unknown, callback: () => Promise<void>) => callback().catch(submitFailure));
    bindOtxOptions();
  });
  it('loads presence only and preserves an unsaved draft', async () => {
    const field = document.querySelector<HTMLInputElement>('#otx-api-key')!;
    await loadOtxApiKey();
    expect(field.value).toBe('');
    expect(field.placeholder).toBe('optApiKeySavedPlaceholder');
    field.value = 'draft-key'; await loadOtxApiKey(true);
    expect(field.value).toBe('draft-key');
    expect(sendMessage).toHaveBeenCalledWith('HAS_API_KEY', { integrationId: 'otx' });
    expect(optionsIntegrationTabIds()).toContain('otx');
  });
  it('saves and clears keys through the service worker; empty save is a no-op', async () => {
    const field = document.querySelector<HTMLInputElement>('#otx-api-key')!;
    document.querySelector('#otx-key-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalled());
    expect(sendMessage.mock.calls.some(([type]) => type === 'SAVE_API_KEY')).toBe(false);
    field.value = 'draft-key';
    document.querySelector('#otx-key-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(field.value).toBe(''));
    expect(sendMessage).toHaveBeenCalledWith('SAVE_API_KEY', { integrationId: 'otx', apiKey: 'draft-key' });
    document.querySelector<HTMLButtonElement>('#btn-clear-otx-key')!.click();
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith('CLEAR_API_KEY', { integrationId: 'otx' }));
  });
  it('uses draft credentials for explicit tests and shows controlled errors', async () => {
    document.querySelector<HTMLInputElement>('#otx-api-key')!.value = 'draft-key';
    sendMessage.mockResolvedValue({ ok: false, detail: 'errorOtxRateLimit' });
    document.querySelector<HTMLButtonElement>('#btn-test-otx-api')!.click();
    await vi.waitFor(() => expect(document.getElementById('otx-integration-status')?.textContent).toBe('errorOtxRateLimit'));
    expect(sendMessage).toHaveBeenCalledWith('TEST_INTEGRATION_CONNECTION', { integrationId: 'otx', apiKey: 'draft-key' });
  });
  it('explains a draft instead of showing not configured while typing', () => {
    const field = document.querySelector<HTMLInputElement>('#otx-api-key')!;
    field.value = 'draft-key'; field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.getElementById('otx-integration-status')?.textContent).toBe('optOtxKeyDraft');
  });
  it('shows a reload hint for an older SW presence rejection, preserving the key', async () => {
    const field = document.querySelector<HTMLInputElement>('#otx-api-key')!; field.value = 'draft-key';
    sendMessage.mockResolvedValue({ ok: false, error: 'invalid_payload' });
    await loadOtxApiKey();
    expect(field.value).toBe('draft-key');
    expect(document.getElementById('otx-integration-status')?.textContent).toBe('errorOtxReloadRequired');
  });
  it('translates unknown testConnection responses into a reload hint', async () => {
    sendMessage.mockResolvedValue({ ok: false, error: 'unknown_integration', detail: 'No testConnection for otx' });
    document.querySelector<HTMLButtonElement>('#btn-test-otx-api')!.click();
    await vi.waitFor(() => expect(document.getElementById('otx-integration-status')?.textContent).toBe('errorOtxReloadRequired'));
    expect(document.body.textContent).not.toContain('No testConnection');
  });
  it.each([
    [{ ok: false, error: 'invalid_payload' }, { ok: true, hasKey: false }, 'errorOtxReloadRequired'],
    [{ ok: true }, { ok: true, hasKey: false }, 'errorOtxSaveFailed'],
  ])('requires acknowledgement and confirmed storage before clearing the field %#', async (ack, presence, message) => {
    const field = document.querySelector<HTMLInputElement>('#otx-api-key')!; field.value = 'draft-key';
    sendMessage.mockImplementation(async type => type === 'SAVE_API_KEY' ? ack : presence);
    document.querySelector('#otx-key-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(submitFailure).toHaveBeenCalledTimes(1));
    expect(field.value).toBe('draft-key');
    expect(document.getElementById('otx-integration-status')?.textContent).toBe(message);
  });
  it('does not treat a failed presence request as missing configuration', async () => {
    sendMessage.mockRejectedValue(new Error('transport failed'));
    await loadOtxApiKey(true);
    expect(document.getElementById('otx-integration-status')?.textContent).toBe('errorOtxUnavailable');
  });
  it('does not overwrite a completed connection test with a delayed presence result', async () => {
    let complete!: (value: unknown) => void;
    sendMessage.mockImplementation(type => type === 'HAS_API_KEY'
      ? new Promise(resolve => { complete = resolve; }) : Promise.resolve({ ok: true }));
    const pending = loadOtxApiKey(true);
    document.querySelector<HTMLButtonElement>('#btn-test-otx-api')!.click();
    await vi.waitFor(() => expect(document.getElementById('otx-integration-status')?.textContent).toBe('popupConnOk'));
    complete({ ok: true, hasKey: false }); await pending;
    expect(document.getElementById('otx-integration-status')?.textContent).toBe('popupConnOk');
  });
  it('does not erase an input entered during initial presence loading', async () => {
    let complete!: (value: unknown) => void;
    sendMessage.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    const pending = loadOtxApiKey();
    const field = document.querySelector<HTMLInputElement>('#otx-api-key')!;
    field.value = 'new-draft'; field.dispatchEvent(new Event('input', { bubbles: true }));
    complete({ ok: true, hasKey: false }); await pending;
    expect(field.value).toBe('new-draft');
    expect(document.getElementById('otx-integration-status')?.textContent).toBe('optOtxKeyDraft');
  });
  it('saves enable/rate settings while retaining other provider preferences', async () => {
    await chrome.storage.local.set({ [INTEGRATION_ENABLED_KEY]: { vt: false },
      [INTEGRATION_RATE_LIMITS_KEY]: { vt: { enabled: true, intervalMs: 16_000, intervalCap: 1 } } });
    document.querySelector<HTMLInputElement>('#integration-enabled-otx')!.checked = false;
    document.querySelector<HTMLInputElement>('#rate-otx-enabled')!.checked = true;
    document.querySelector<HTMLInputElement>('#rate-otx-interval')!.value = '7';
    document.querySelector('#otx-integration-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(async () => {
      const stored = await chrome.storage.local.get([INTEGRATION_ENABLED_KEY, INTEGRATION_RATE_LIMITS_KEY]);
      expect(stored[INTEGRATION_ENABLED_KEY]).toMatchObject({ vt: false, otx: false });
      expect(stored[INTEGRATION_RATE_LIMITS_KEY]).toMatchObject({ vt: { intervalMs: 16_000 }, otx: { enabled: true, intervalMs: 7_000 } });
    });
  });
});
