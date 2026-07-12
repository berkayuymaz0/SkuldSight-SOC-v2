// sender-guards modülündeki bağlam, güven ve rate limit davranışlarını Vitest ile doğrular.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CONTENT_SCAN_RATE_LIMIT,
  CONTENT_SCAN_WINDOW_MS,
  MESSAGE_CONTEXT_MATRIX,
  checkContentScanRateLimit,
  getSenderContext,
  isMessageAllowedForSender,
  isTrustedRuntimeSender,
} from '@/messaging/sender-guards';
import type { Runtime } from 'webextension-polyfill';

const EXT_ID = 'test-extension-id';

function sender(partial: Record<string, unknown>): Runtime.MessageSender {
  return { id: EXT_ID, ...partial } as Runtime.MessageSender;
}

describe('sender-guards', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', { runtime: { id: EXT_ID } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  describe('getSenderContext', () => {
    it('classifies popup, sidepanel, options, content, and extension senders', () => {
      expect(getSenderContext(sender({ url: 'chrome-extension://x/popup.html' }))).toBe('popup');
      expect(getSenderContext(sender({ url: 'chrome-extension://x/sidepanel.html' }))).toBe(
        'popup',
      );
      expect(getSenderContext(sender({ url: 'chrome-extension://x/options.html' }))).toBe(
        'options',
      );
      expect(
        getSenderContext(sender({ tab: { url: 'https://example.com/ioc' } })),
      ).toBe('content');
      expect(getSenderContext(sender({ url: 'chrome-extension://x/background.js' }))).toBe(
        'extension',
      );
      expect(getSenderContext(undefined)).toBe('unknown');
    });
  });

  describe('isTrustedRuntimeSender', () => {
    it('requires sender.id to match the extension id', () => {
      expect(isTrustedRuntimeSender(sender({ url: 'chrome-extension://x/popup.html' }))).toBe(true);
      expect(isTrustedRuntimeSender(sender({ id: 'other-extension' }))).toBe(false);
      expect(isTrustedRuntimeSender(undefined)).toBe(false);
      expect(isTrustedRuntimeSender({ url: 'chrome-extension://x/popup.html' } as Runtime.MessageSender)).toBe(
        false,
      );
    });
  });

  describe('MESSAGE_CONTEXT_MATRIX', () => {
    it('allows popup for scan and feed messages but not options-only keys', () => {
      const popup = sender({ url: 'chrome-extension://x/popup.html' });
      expect(isMessageAllowedForSender('GET_NEWS', popup)).toBe(true);
      expect(isMessageAllowedForSender('TEST_ABUSE_CONNECTION', popup)).toBe(false);
    });

    it('allows options for API test messages', () => {
      const options = sender({ url: 'chrome-extension://x/options.html' });
      expect(isMessageAllowedForSender('TEST_ABUSE_CONNECTION', options)).toBe(true);
      expect(isMessageAllowedForSender('GET_CONTENT_SETTINGS', options)).toBe(true);
    });

    it('allows content script for settings and queue only', () => {
      const content = sender({ tab: { url: 'https://example.com/' } });
      expect(isMessageAllowedForSender('GET_CONTENT_SETTINGS', content)).toBe(true);
      expect(isMessageAllowedForSender('GET_QUEUE', content)).toBe(true);
      expect(isMessageAllowedForSender('GET_NEWS', content)).toBe(false);
    });

    it('defines an allow-list entry for every guarded message type', () => {
      const guarded = [
        'GET_CONTENT_SETTINGS',
        'GET_QUEUE',
        'GET_NEWS',
        'REFRESH_NEWS',
        'GET_USOM',
        'REFRESH_USOM',
        'GET_USOM_DETAIL',
        'SEARCH_USOM_ADDRESSES',
        'GET_RECENT_HISTORY',
        'GET_BATCH_HISTORY',
        'SAVE_BATCH_HISTORY',
        'CLEAR_HISTORY_SECTION',
        'VT_REANALYZE',
        'GET_VT_QUOTAS',
        'ENRICH_ABUSE_FOR_IP',
        'ENRICH_USOM_FOR_IOC',
        'TEST_VT_CONNECTION',
        'TEST_ABUSE_CONNECTION',
        'APPLY_UI_MODE',
        'CLEAR_SCAN_CACHE',
      ];
      for (const type of guarded) {
        expect(MESSAGE_CONTEXT_MATRIX[type]?.length).toBeGreaterThan(0);
      }
    });
  });

  describe('checkContentScanRateLimit', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    it('rejects invalid tab ids', () => {
      expect(checkContentScanRateLimit(0)).toEqual({
        ok: false,
        errorKey: 'errorContentScanRateLimit',
      });
    });

    it('allows up to CONTENT_SCAN_RATE_LIMIT scans per window', () => {
      const tabId = 42;
      for (let i = 0; i < CONTENT_SCAN_RATE_LIMIT; i++) {
        expect(checkContentScanRateLimit(tabId)).toEqual({ ok: true });
      }
      expect(checkContentScanRateLimit(tabId)).toEqual({
        ok: false,
        errorKey: 'errorContentScanRateLimit',
      });
    });

    it('resets the window after CONTENT_SCAN_WINDOW_MS', () => {
      const tabId = 99;
      for (let i = 0; i < CONTENT_SCAN_RATE_LIMIT; i++) {
        checkContentScanRateLimit(tabId);
      }
      expect(checkContentScanRateLimit(tabId).ok).toBe(false);

      vi.advanceTimersByTime(CONTENT_SCAN_WINDOW_MS + 1);
      expect(checkContentScanRateLimit(tabId)).toEqual({ ok: true });
    });
  });
});
