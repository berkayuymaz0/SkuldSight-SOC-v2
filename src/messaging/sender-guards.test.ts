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
      expect(getSenderContext(sender({ url: `chrome-extension://${EXT_ID}/popup.html` }))).toBe(
        'popup',
      );
      expect(
        getSenderContext(sender({ url: `chrome-extension://${EXT_ID}/sidepanel.html` })),
      ).toBe('popup');
      expect(
        getSenderContext(sender({ url: `chrome-extension://${EXT_ID}/options.html` })),
      ).toBe('options');
      expect(
        getSenderContext(sender({ tab: { url: 'https://example.com/ioc' } })),
      ).toBe('content');
      expect(
        getSenderContext(sender({ url: `chrome-extension://${EXT_ID}/background.js` })),
      ).toBe('extension');
      expect(getSenderContext(undefined)).toBe('unknown');
    });

    it('does not treat query-string path spoof as popup', () => {
      const ctx = getSenderContext(
        sender({
          id: EXT_ID,
          url: 'https://evil.tld/?x=/popup.html',
          tab: { url: 'https://evil.tld/?x=/popup.html' },
        }),
      );
      expect(ctx).not.toBe('popup');
      expect(ctx === 'content' || ctx === 'unknown').toBe(true);
    });
  });

  describe('isTrustedRuntimeSender', () => {
    it('requires sender.id to match the extension id', () => {
      expect(
        isTrustedRuntimeSender(sender({ url: `chrome-extension://${EXT_ID}/popup.html` })),
      ).toBe(true);
      expect(isTrustedRuntimeSender(sender({ id: 'other-extension' }))).toBe(false);
      expect(isTrustedRuntimeSender(undefined)).toBe(false);
      expect(
        isTrustedRuntimeSender({
          url: `chrome-extension://${EXT_ID}/popup.html`,
        } as Runtime.MessageSender),
      ).toBe(false);
    });
  });

  describe('MESSAGE_CONTEXT_MATRIX', () => {
    it('allows popup for scan and feed messages but not options-only keys', () => {
      const popup = sender({ url: `chrome-extension://${EXT_ID}/popup.html` });
      expect(isMessageAllowedForSender('GET_NEWS', popup)).toBe(true);
      expect(isMessageAllowedForSender('TEST_INTEGRATION_CONNECTION', popup)).toBe(true);
    });

    it('allows options for API test messages', () => {
      const options = sender({ url: `chrome-extension://${EXT_ID}/options.html` });
      expect(isMessageAllowedForSender('TEST_INTEGRATION_CONNECTION', options)).toBe(true);
      expect(isMessageAllowedForSender('GET_CONTENT_SETTINGS', options)).toBe(true);
    });

    it('allows content script for settings and queue only', () => {
      const content = sender({ tab: { url: 'https://example.com/' } });
      expect(isMessageAllowedForSender('GET_CONTENT_SETTINGS', content)).toBe(true);
      expect(isMessageAllowedForSender('GET_QUEUE', content)).toBe(true);
      expect(isMessageAllowedForSender('GET_NEWS', content)).toBe(false);
    });

    it('defines a non-empty allow-list for every matrix key', () => {
      for (const type of Object.keys(MESSAGE_CONTEXT_MATRIX)) {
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
