// chrome.storage.local ve typed storage sarmalayıcılarını fake-browser ile doğrular.

import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing';

import { getApiKeys, getContentSettings, localStorage, storageSet } from '@/services/storage';
import { INTEGRATION_RATE_LIMITS_KEY } from '@/shared/rate-limits';
import { API_KEY_TTL_MS, apiKeyTtlMs } from '@/shared/core';
import {
  ABUSE_API_KEY,
  ABUSE_API_KEY_SAVED_AT,
  API_KEY_TTL_DAYS_KEY,
  VT_API_KEY,
  VT_API_KEY_SAVED_AT,
  URLSCAN_API_KEY,
  URLSCAN_API_KEY_SAVED_AT,
} from '@/shared/storage-keys';

describe('storage (fake-browser)', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('reads content settings from chrome.storage.local', async () => {
    await storageSet({
      vtUiLang: 'tr',
      vtContentIocBadges: true,
      vtContentPanelScale: 1.35,
      vtPopupTheme: 'dark',
    });

    const settings = await getContentSettings();

    expect(settings).toEqual({
      vtUiLang: 'tr',
      vtContentIocBadges: true,
      vtContentPanelScale: 1.35,
      vtPopupTheme: 'dark',
    });
  });

  it('returns only defined content settings keys', async () => {
    await storageSet({
      vtUiLang: 'en',
      vtApiKey: 'secret-should-not-appear',
    });

    const settings = await getContentSettings();

    expect(settings).toEqual({ vtUiLang: 'en' });
    expect(settings).not.toHaveProperty('vtApiKey');
  });

  it('returns active API keys and clears expired VT keys', async () => {
    const now = Date.now();
    await storageSet({
      [VT_API_KEY]: 'vt-active',
      [VT_API_KEY_SAVED_AT]: now,
      [ABUSE_API_KEY]: 'abuse-expired',
      [ABUSE_API_KEY_SAVED_AT]: now - API_KEY_TTL_MS - 1,
    });

    const keys = await getApiKeys();

    expect(keys.vt).toEqual({ key: 'vt-active', expired: false });
    expect(keys.abuse).toEqual({ key: '', expired: true });
    expect(keys.urlscan).toEqual({ key: '', expired: false });

    const stored = await fakeBrowser.storage.local.get([ABUSE_API_KEY, ABUSE_API_KEY_SAVED_AT]);
    expect(stored[ABUSE_API_KEY]).toBe('');
    // savedAt kept as durable expired marker for HAS_API_KEY UX
    expect(stored[ABUSE_API_KEY_SAVED_AT]).toBe(now - API_KEY_TTL_MS - 1);
  });

  it('reads an active URLScan.io key through the shared vault', async () => {
    const now = Date.now();
    await storageSet({
      [URLSCAN_API_KEY]: 'urlscan-active',
      [URLSCAN_API_KEY_SAVED_AT]: now,
    });
    const keys = await getApiKeys();
    expect(keys.urlscan).toEqual({ key: 'urlscan-active', expired: false });
  });

  it('keeps expired=true on repeated HAS_API_KEY-style reads after wipe', async () => {
    const now = Date.now();
    await storageSet({
      [VT_API_KEY]: 'vt-expired',
      [VT_API_KEY_SAVED_AT]: now - API_KEY_TTL_MS - 1,
    });

    const first = await getApiKeys();
    expect(first.vt).toEqual({ key: '', expired: true });

    const second = await getApiKeys();
    expect(second.vt).toEqual({ key: '', expired: true });
  });

  it('does not wipe a freshly saved key when TTL wipe races SAVE_API_KEY', async () => {
    const { getStoredApiKeyState, saveStoredApiKey } = await import('@/services/storage');
    const expiredAt = Date.now() - API_KEY_TTL_MS - 1;
    await storageSet({
      [VT_API_KEY]: 'vt-expired',
      [VT_API_KEY_SAVED_AT]: expiredAt,
    });

    // Simulate concurrent save between expired read and wipe by writing mid-flight.
    const originalGet = fakeBrowser.storage.local.get.bind(fakeBrowser.storage.local);
    let reads = 0;
    fakeBrowser.storage.local.get = (async (keys: string | string[]) => {
      reads += 1;
      const data = await originalGet(keys);
      if (reads === 1) {
        await saveStoredApiKey('vt', 'vt-fresh');
      }
      return data;
    }) as typeof fakeBrowser.storage.local.get;

    const state = await getStoredApiKeyState('vt');
    expect(state).toEqual({ key: 'vt-fresh', expired: false });
    const stored = await fakeBrowser.storage.local.get([VT_API_KEY, VT_API_KEY_SAVED_AT]);
    expect(stored[VT_API_KEY]).toBe('vt-fresh');
    expect(Number(stored[VT_API_KEY_SAVED_AT])).toBeGreaterThan(expiredAt);
  });

  it('clears expired VT key and user handle via getApiKeys', async () => {
    const now = Date.now();
    await storageSet({
      [VT_API_KEY]: 'vt-expired',
      [VT_API_KEY_SAVED_AT]: now - API_KEY_TTL_MS - 1,
      vtUserHandle: 'cached-handle',
    });

    const keys = await getApiKeys();

    expect(keys.vt).toEqual({ key: '', expired: true });
    const stored = await fakeBrowser.storage.local.get([
      VT_API_KEY,
      VT_API_KEY_SAVED_AT,
      'vtUserHandle',
    ]);
    expect(stored[VT_API_KEY]).toBe('');
    expect(stored[VT_API_KEY_SAVED_AT]).toBe(now - API_KEY_TTL_MS - 1);
    expect(stored.vtUserHandle).toBe('');
  });

  it('honors user vtApiKeyTtlDays when deciding expiry', async () => {
    const now = Date.now();
    const ageMs = apiKeyTtlMs(7) + 1;
    await storageSet({
      [API_KEY_TTL_DAYS_KEY]: 7,
      [VT_API_KEY]: 'vt-old',
      [VT_API_KEY_SAVED_AT]: now - ageMs,
    });

    const keys = await getApiKeys();
    expect(keys.vt).toEqual({ key: '', expired: true });
  });

  it('keeps key alive when user TTL is longer than age', async () => {
    const now = Date.now();
    // Older than default 14d but within user-selected 30d.
    await storageSet({
      [API_KEY_TTL_DAYS_KEY]: 30,
      [VT_API_KEY]: 'vt-kept',
      [VT_API_KEY_SAVED_AT]: now - apiKeyTtlMs(20),
    });

    const keys = await getApiKeys();
    expect(keys.vt).toEqual({ key: 'vt-kept', expired: false });
  });

  it('falls back to 14-day TTL when vtApiKeyTtlDays is invalid', async () => {
    const now = Date.now();
    await storageSet({
      [API_KEY_TTL_DAYS_KEY]: 15,
      [VT_API_KEY]: 'vt-default-ttl',
      [VT_API_KEY_SAVED_AT]: now - API_KEY_TTL_MS - 1,
    });

    const keys = await getApiKeys();
    expect(keys.vt).toEqual({ key: '', expired: true });
  });

  it('persists integration rate limits via defineExtensionStorage', async () => {
    const limits = {
      vt: { enabled: true, intervalMs: 16_000, intervalCap: 1 },
      abuse: { enabled: false, intervalMs: 5_000, intervalCap: 1 },
    };

    await localStorage.setItem(INTEGRATION_RATE_LIMITS_KEY, limits);
    const stored = await localStorage.getItem(INTEGRATION_RATE_LIMITS_KEY);

    expect(stored).toEqual(limits);
  });
});
