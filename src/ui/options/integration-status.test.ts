/** @vitest-environment happy-dom */
import { beforeEach, expect, it, vi } from 'vitest';

const { sendMessage, lang } = vi.hoisted(() => ({ sendMessage: vi.fn(), lang: { value: 'en' } }));
vi.mock('@/messaging/protocol', () => ({ sendMessage }));
vi.mock('./settings', () => ({
  t: (key: string, vars?: object) => `${lang.value}:${key}${vars ? JSON.stringify(vars) : ''}`,
}));

import {
  connectionErrorText,
  forgetDraftTestResult,
  refreshAbuseIntegrationStatus,
  refreshVtIntegrationStatus,
  repaintIntegrationStatuses,
  showConnectionTestResult,
} from './integration-status';
import { dom } from './state';

beforeEach(() => {
  dom.vtIntegrationStatus = document.createElement('span');
  dom.vtQuotaHint = document.createElement('span');
  dom.abuseIntegrationStatus = document.createElement('span');
  dom.tabIntegrations = document.createElement('button');
  lang.value = 'en';
  sendMessage.mockReset();
});

it('repaints the known state and quota in the new language without another request', async () => {
  sendMessage.mockImplementation(async (type: string) =>
    type === 'HAS_API_KEY' ? { hasKey: true }
      : type === 'GET_VT_QUOTAS' ? { ok: true, daily: { allowed: 500, remaining: 400 } }
        : { ok: true, username: 'demo' });
  await refreshVtIntegrationStatus();
  const calls = sendMessage.mock.calls.length;
  // What applying data-i18n does to the element.
  dom.vtIntegrationStatus!.textContent = 'tr:optStatusNotConfigured';
  lang.value = 'tr';
  repaintIntegrationStatuses();
  expect(dom.vtIntegrationStatus!.textContent).toBe('tr:popupConnOk · demo');
  expect(dom.vtQuotaHint!.textContent).toContain('tr:vtQuotaDaily');
  expect(sendMessage).toHaveBeenCalledTimes(calls);
});

it('does not spend an AbuseIPDB query to show that a key is saved', async () => {
  sendMessage.mockResolvedValue({ ok: true, hasKey: true });
  await refreshAbuseIntegrationStatus();
  expect(dom.abuseIntegrationStatus!.textContent).toBe('en:optStatusConfiguredTestOnDemand');
  expect(sendMessage.mock.calls.map(([type]) => type)).toEqual(['HAS_API_KEY']);
});

it('never shows the provider text and keeps an HTTP status', () => {
  expect(connectionErrorText('abuse', { error: 'request_failed', errorKey: 'errorAbuseRateLimit' })).toBe('en:errorAbuseRateLimit');
  expect(connectionErrorText('vt', { error: 'http_503' })).toBe('en:popupConnFail (HTTP 503)');
  expect(connectionErrorText('urlscan', { error: 'exception' })).toBe('en:toastUrlscanTestFail');
});

it('reports a typed key as unsaved without touching the saved state', async () => {
  sendMessage.mockResolvedValue({ ok: true, hasKey: true });
  await refreshVtIntegrationStatus();
  await refreshAbuseIntegrationStatus();
  const alert = () => dom.tabIntegrations!.classList.contains('has-tab-alert');
  expect(alert()).toBe(false);
  showConnectionTestResult('abuse', { ok: true }, true);
  expect(dom.abuseIntegrationStatus!.textContent).toBe('en:optStatusDraftOk');
  showConnectionTestResult('abuse', { ok: false, error: 'unauthorized' }, true);
  expect(dom.abuseIntegrationStatus!.textContent).toContain('en:optStatusDraftBad');
  expect(alert()).toBe(false);
  forgetDraftTestResult('abuse');
  await vi.waitFor(() =>
    expect(dom.abuseIntegrationStatus!.textContent).toBe('en:optStatusConfiguredTestOnDemand'),
  );
});

it('says that the typed VirusTotal user name does not belong to the key', async () => {
  showConnectionTestResult('vt', { ok: true, usernameUnverified: true }, false);
  expect(dom.vtIntegrationStatus!.textContent).toBe('en:popupConnOk · en:vtUsernameUnverified');
});
