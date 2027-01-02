// chrome.storage.local ve typed storage sarmalayıcılarını fake-browser ile doğrular.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

import { getContentSettings, getStoredApiKeyState, localStorage, saveStoredApiKey, storageSet } from '@/services/storage';
import { INTEGRATION_RATE_LIMITS_KEY } from '@/shared/rate-limits';
import { API_KEY_TTL_MS, apiKeyTtlMs } from '@/shared/core';
import {
  ABUSECH_API_KEY,
  ABUSECH_API_KEY_SAVED_AT,
  ABUSE_API_KEY,
  ABUSE_API_KEY_SAVED_AT,
  API_KEY_TTL_DAYS_KEY,
  VT_API_KEY,
  VT_API_KEY_SAVED_AT,
  URLSCAN_API_KEY,
  URLSCAN_API_KEY_SAVED_AT,
} from '@/shared/storage-keys';

describe('storage (fake-browser)', () => {
  it('uses the shared vault and retention setting for OTX without touching existing keys', async () => {
    const { saveStoredApiKey, getStoredApiKeyState, hasStoredApiKey } = await import('@/services/storage');
    await saveStoredApiKey('vt', 'vt-test');
    await saveStoredApiKey('otx', 'otx-test');
    const saved = await hasStoredApiKey('otx');
    expect(saved).toMatchObject({ hasKey: true, expired: false });
    expect(Math.abs(saved.expiresAt! - Date.now() - API_KEY_TTL_MS)).toBeLessThan(5_000);
    await storageSet({ vtApiKeyTtlDays: 7 });
    expect((await hasStoredApiKey('otx')).expiresAt).toBeLessThan(saved.expiresAt!);
    await storageSet({ vtApiKeyTtlDays: 14 });
    await storageSet({ otxApiKeySavedAt: Date.now() - API_KEY_TTL_MS - 1 });
    expect(await getStoredApiKeyState('otx')).toEqual({ key: '', expired: true });
    expect(await getStoredApiKeyState('vt')).toEqual({ key: 'vt-test', expired: false });
    await saveStoredApiKey('otx', '');
    expect(await hasStoredApiKey('otx')).toEqual({ hasKey: false, expired: false });
  });
  it('shares save, read, expiry and clear across all abuse.ch source aliases', async () => {
    const { saveStoredApiKey, getStoredApiKeyState, hasStoredApiKey } = await import('@/services/storage');
    for (const id of ['threatfox', 'urlhaus', 'malwarebazaar']) {
      await saveStoredApiKey(id, 'test-key');
      expect(await hasStoredApiKey(id)).toMatchObject({ hasKey: true, expired: false });
      expect(await getStoredApiKeyState(id)).toEqual({ key: 'test-key', expired: false });
      await storageSet({ [ABUSECH_API_KEY_SAVED_AT]: Date.now() - API_KEY_TTL_MS - 1 });
      expect(await getStoredApiKeyState(id)).toEqual({ key: '', expired: true });
      await saveStoredApiKey(id, '');
      expect(await hasStoredApiKey(id)).toEqual({ hasKey: false, expired: false });
    }
  });
  beforeEach(() => {
    fakeBrowser.reset();
    // fake-browser exposes the API but leaves access-level behavior unimplemented.
    vi.spyOn(fakeBrowser.storage.local, 'setAccessLevel').mockResolvedValue(undefined);
  });

  it('migrates the newest legacy key once, preserving its TTL for every source', async () => {
    const { getStoredApiKeyState } = await import('@/services/storage');
    const savedAt = Date.now() - 60_000;
    await storageSet({ threatfoxApiKey: 'older', threatfoxApiKeySavedAt: savedAt - 60_000,
      urlhausApiKey: 'latest', urlhausApiKeySavedAt: savedAt });
    const states = await Promise.all(['threatfox', 'urlhaus', 'malwarebazaar'].map(getStoredApiKeyState));
    expect(states).toEqual(Array(3).fill({ key: 'latest', expired: false }));
    const stored = await fakeBrowser.storage.local.get(null);
    expect(stored[ABUSECH_API_KEY]).toBe('latest');
    expect(stored[ABUSECH_API_KEY_SAVED_AT]).toBe(savedAt);
    expect(stored).not.toHaveProperty('threatfoxApiKey');
    expect(stored).not.toHaveProperty('urlhausApiKey');
  });

  it('keeps expired legacy keys expired rather than granting a new TTL', async () => {
    const { getStoredApiKeyState } = await import('@/services/storage');
    const savedAt = Date.now() - API_KEY_TTL_MS - 1;
    await storageSet({ malwarebazaarApiKey: 'expired', malwarebazaarApiKeySavedAt: savedAt });
    expect(await getStoredApiKeyState('threatfox')).toEqual({ key: '', expired: true });
    expect(await getStoredApiKeyState('urlhaus')).toEqual({ key: '', expired: true });
    const stored = await fakeBrowser.storage.local.get(null);
    expect(stored[ABUSECH_API_KEY]).toBe('');
    expect(stored[ABUSECH_API_KEY_SAVED_AT]).toBe(savedAt);
    expect(stored).not.toHaveProperty('malwarebazaarApiKey');
  });

  it('serializes migration with shared save/clear and does not restore deleted keys', async () => {
    const { getStoredApiKeyState, saveStoredApiKey } = await import('@/services/storage');
    await storageSet({ urlhausApiKey: 'legacy', urlhausApiKeySavedAt: Date.now() });
    await Promise.all([getStoredApiKeyState('urlhaus'), saveStoredApiKey('malwarebazaar', 'replacement')]);
    expect(await getStoredApiKeyState('threatfox')).toEqual({ key: 'replacement', expired: false });
    await Promise.all([getStoredApiKeyState('threatfox'), saveStoredApiKey('urlhaus', '')]);
    expect(await getStoredApiKeyState('malwarebazaar')).toEqual({ key: '', expired: false });
    expect((await fakeBrowser.storage.local.get(null))[ABUSECH_API_KEY]).toBe('');
  });

  it('treats an existing shared key or explicit clear as authoritative over legacy values', async () => {
    const { getStoredApiKeyState } = await import('@/services/storage');
    await storageSet({ [ABUSECH_API_KEY]: '', [ABUSECH_API_KEY_SAVED_AT]: 0,
      threatfoxApiKey: 'must-not-return', threatfoxApiKeySavedAt: Date.now() });
    expect(await getStoredApiKeyState('threatfox')).toEqual({ key: '', expired: false });
    expect(await fakeBrowser.storage.local.get('threatfoxApiKey')).toEqual({});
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

    expect(await getStoredApiKeyState('vt')).toEqual({ key: 'vt-active', expired: false });
    expect(await getStoredApiKeyState('abuse')).toEqual({ key: '', expired: true });
    expect(await getStoredApiKeyState('urlscan')).toEqual({ key: '', expired: false });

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
    expect(await getStoredApiKeyState('urlscan')).toEqual({ key: 'urlscan-active', expired: false });
  });

  it('keeps expired=true on repeated HAS_API_KEY-style reads after wipe', async () => {
    const now = Date.now();
    await storageSet({
      [VT_API_KEY]: 'vt-expired',
      [VT_API_KEY_SAVED_AT]: now - API_KEY_TTL_MS - 1,
    });

    expect(await getStoredApiKeyState('vt')).toEqual({ key: '', expired: true });
    expect(await getStoredApiKeyState('vt')).toEqual({ key: '', expired: true });
  });

  it.each(['read', 'wipe'] as const)(
    'does not wipe a freshly saved key when SAVE_API_KEY lands during the TTL %s',
    async (window) => {
      const expiredAt = Date.now() - API_KEY_TTL_MS - 1;
      await storageSet({ [VT_API_KEY]: 'vt-expired', [VT_API_KEY_SAVED_AT]: expiredAt });

      const area = fakeBrowser.storage.local;
      const originalGet = area.get.bind(area);
      const originalSet = area.set.bind(area);
      let save: Promise<void> | undefined;
      const fireSave = async () => {
        if (save) return;
        save = saveStoredApiKey('vt', 'vt-fresh');
        // Give an unserialized save time to finish before the TTL path continues.
        await new Promise((resolve) => setTimeout(resolve, 10));
      };
      if (window === 'read') {
        area.get = (async (keys: string | string[]) => {
          const data = await originalGet(keys);
          await fireSave();
          return data;
        }) as typeof area.get;
      } else {
        area.set = (async (items: Record<string, unknown>) => {
          if (items[VT_API_KEY] === '') await fireSave();
          return originalSet(items);
        }) as typeof area.set;
      }

      const state = await getStoredApiKeyState('vt');
      await save;
      area.get = originalGet;
      area.set = originalSet;
      expect(state).toEqual({ key: '', expired: true });
      const stored = await area.get([VT_API_KEY, VT_API_KEY_SAVED_AT]);
      expect(stored[VT_API_KEY]).toBe('vt-fresh');
      expect(Number(stored[VT_API_KEY_SAVED_AT])).toBeGreaterThan(expiredAt);
      expect(await getStoredApiKeyState('vt')).toEqual({ key: 'vt-fresh', expired: false });
    },
  );

  it('clears expired VT key and user handle', async () => {
    const now = Date.now();
    await storageSet({
      [VT_API_KEY]: 'vt-expired',
      [VT_API_KEY_SAVED_AT]: now - API_KEY_TTL_MS - 1,
      vtUserHandle: 'cached-handle',
    });

    expect(await getStoredApiKeyState('vt')).toEqual({ key: '', expired: true });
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

    expect(await getStoredApiKeyState('vt')).toEqual({ key: '', expired: true });
  });

  it('keeps key alive when user TTL is longer than age', async () => {
    const now = Date.now();
    // Older than default 14d but within user-selected 30d.
    await storageSet({
      [API_KEY_TTL_DAYS_KEY]: 30,
      [VT_API_KEY]: 'vt-kept',
      [VT_API_KEY_SAVED_AT]: now - apiKeyTtlMs(20),
    });

    expect(await getStoredApiKeyState('vt')).toEqual({ key: 'vt-kept', expired: false });
  });

  it('falls back to 14-day TTL when vtApiKeyTtlDays is invalid', async () => {
    const now = Date.now();
    await storageSet({
      [API_KEY_TTL_DAYS_KEY]: 15,
      [VT_API_KEY]: 'vt-default-ttl',
      [VT_API_KEY_SAVED_AT]: now - API_KEY_TTL_MS - 1,
    });

    expect(await getStoredApiKeyState('vt')).toEqual({ key: '', expired: true });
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
