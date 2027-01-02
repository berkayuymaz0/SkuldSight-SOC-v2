// Anahtar değişimi ve başarılı yanıt, eski arıza işaretini kaldırır.

import { beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  clearProviderHealthForTests,
  isProviderDegraded,
  markProviderDegraded,
  recordProviderRecovered,
} from '@/services/integrations/provider-health';

import { registerScanMessageHandlers } from './scan-message-handlers';

const handlers = new Map<string, (data: unknown) => Promise<unknown>>();

beforeEach(() => {
  fakeBrowser.reset();
  clearProviderHealthForTests();
  (chrome.storage.local as unknown as { setAccessLevel: unknown }).setAccessLevel = async () => {};
  registerScanMessageHandlers(((name: string, fn: never) => handlers.set(name, fn)) as never);
});

it('lifts the degraded mark when a key is saved or removed', async () => {
  markProviderDegraded('abuse', 'http-429');
  await handlers.get('SAVE_API_KEY')!({ integrationId: 'abuse', apiKey: 'a'.repeat(80) });
  expect(isProviderDegraded('abuse')).toBe(false);
  markProviderDegraded('abuse', 'http-5xx');
  await handlers.get('CLEAR_API_KEY')!({ integrationId: 'abuse' });
  expect(isProviderDegraded('abuse')).toBe(false);
});

it('covers every abuse.ch source: they share one key', async () => {
  const ids = ['threatfox', 'urlhaus', 'malwarebazaar'];
  ids.forEach((id) => markProviderDegraded(id, 'http-429'));
  await handlers.get('SAVE_API_KEY')!({ integrationId: 'threatfox', apiKey: 'b'.repeat(48) });
  expect(ids.map(isProviderDegraded)).toEqual([false, false, false]);
});

it('a success ends an outage mark but not a rate-limit mark', () => {
  markProviderDegraded('usom', 'timeout');
  markProviderDegraded('vt', 'http-429');
  recordProviderRecovered('usom');
  recordProviderRecovered('vt');
  expect([isProviderDegraded('usom'), isProviderDegraded('vt')]).toEqual([false, true]);
});

it('a quota request takes no scan slot', async () => {
  const fetchMock = vi.fn(async () => new Response(
    '{"data":{"id":"analyst42","api_requests_daily":{"user":{"used":1,"allowed":500}}}}', { status: 200 },
  ));
  vi.stubGlobal('fetch', fetchMock);
  const started = Date.now();
  for (let i = 0; i < 3; i++) {
    await expect(handlers.get('GET_VT_QUOTAS')!({ apiKey: 'c'.repeat(64) })).resolves.toMatchObject({ ok: true });
  }
  // Behind the limiter (4 per minute) the second call alone would wait about 15 s.
  expect(Date.now() - started).toBeLessThan(3000);
  vi.unstubAllGlobals();
});
