// sender-guards modülündeki bağlam, güven ve rate limit davranışlarını Vitest ile doğrular.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CONTENT_SCAN_RATE_LIMIT,
  CONTENT_SCAN_WINDOW_MS,
  MESSAGE_CONTEXT_MATRIX,
  canConnectPort,
  checkContentScanRateLimit,
  getSenderContext,
  isMessageAllowedForSender,
  isTrustedContentSender,
  isTrustedRuntimeSender,
  parseBatchScanMessage,
  parseSingleScanMessage,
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

    it('recognizes content scripts by the sending frame URL', () => {
      // https iframe inside an http page (allFrames content script)
      expect(getSenderContext(sender({ url: 'https://frame.example/', tab: { url: 'http://top.example/' } })))
        .toBe('content');
      // tab URL not exposed to the extension
      expect(getSenderContext(sender({ url: 'https://a.example/', tab: { id: 7 } }))).toBe('content');
      // a sender without a tab is never content, whatever its URL
      expect(getSenderContext(sender({ url: 'https://a.example/' }))).toBe('unknown');
      expect(getSenderContext(sender({ url: 'http://a.example/', tab: { url: 'http://a.example/' } })))
        .toBe('unknown');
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
    it.each(['constructor', 'toString', '__proto__'])('rejects inherited message name %s', type => {
      expect(isMessageAllowedForSender(type, sender({ url: `chrome-extension://${EXT_ID}/options.html` }))).toBe(false);
    });

    it('does not grant options privileges to a nested path with the same filename', () => {
      const nested = sender({ url: `chrome-extension://${EXT_ID}/other/options.html` });
      expect(isMessageAllowedForSender('SAVE_API_KEY', nested)).toBe(false);
      expect(canConnectPort('vt-batch', nested)).toBe(false);
    });

    it('allows popup for scan and feed messages but not options-only keys', () => {
      const popup = sender({ url: `chrome-extension://${EXT_ID}/popup.html` });
      expect(isMessageAllowedForSender('GET_NEWS', popup)).toBe(true);
      expect(isMessageAllowedForSender('TEST_INTEGRATION_CONNECTION', popup)).toBe(true);
      expect(isMessageAllowedForSender('GET_URLSCAN_SCREENSHOT', popup)).toBe(true);
      expect(isMessageAllowedForSender('SUBMIT_URLSCAN_SCAN', popup)).toBe(true);
      expect(isMessageAllowedForSender('GET_URLSCAN_SCAN_RESULT', popup)).toBe(true);
    });

    it('allows options for API test messages', () => {
      const options = sender({ url: `chrome-extension://${EXT_ID}/options.html` });
      expect(isMessageAllowedForSender('TEST_INTEGRATION_CONNECTION', options)).toBe(true);
      expect(isMessageAllowedForSender('GET_CONTENT_SETTINGS', options)).toBe(true);
      expect(isMessageAllowedForSender('GET_URLSCAN_SCREENSHOT', options)).toBe(false);
      expect(isMessageAllowedForSender('SUBMIT_URLSCAN_SCAN', options)).toBe(false);
    });

    it('allows content script for settings, queue, scorecard scale, and OPEN_UI', () => {
      const content = sender({ tab: { url: 'https://example.com/' } });
      expect(isMessageAllowedForSender('GET_CONTENT_SETTINGS', content)).toBe(true);
      expect(isMessageAllowedForSender('GET_QUEUE', content)).toBe(true);
      expect(isMessageAllowedForSender('SET_CONTENT_PANEL_SCALE', content)).toBe(true);
      expect(isMessageAllowedForSender('OPEN_UI', content)).toBe(true);
      expect(isMessageAllowedForSender('GET_NEWS', content)).toBe(false);
    });

    it('defines a non-empty allow-list for every matrix key', () => {
      for (const type of Object.keys(MESSAGE_CONTEXT_MATRIX)) {
        expect(MESSAGE_CONTEXT_MATRIX[type]?.length).toBeGreaterThan(0);
      }
    });
  });

  describe('canConnectPort', () => {
    it('allows vt-batch only from popup and options pages', () => {
      const popup = sender({ url: `chrome-extension://${EXT_ID}/popup.html` });
      const options = sender({ url: `chrome-extension://${EXT_ID}/options.html` });
      const content = sender({ tab: { url: 'https://example.com/' } });

      expect(canConnectPort('vt-batch', popup)).toBe(true);
      expect(canConnectPort('vt-batch', options)).toBe(true);
      expect(canConnectPort('vt-batch', content)).toBe(false);
      expect(canConnectPort('vt-batch', sender({ id: 'other-extension' }))).toBe(false);
    });

    it('allows vt-single from popup, options, and trusted HTTPS content', () => {
      const popup = sender({ url: `chrome-extension://${EXT_ID}/popup.html` });
      const options = sender({ url: `chrome-extension://${EXT_ID}/options.html` });
      const content = sender({ tab: { id: 7, url: 'https://example.com/' } });

      expect(canConnectPort('vt-single', popup)).toBe(true);
      expect(canConnectPort('vt-single', options)).toBe(true);
      expect(canConnectPort('vt-single', content)).toBe(true);
      expect(canConnectPort('vt-single', sender({ id: 'other-extension' }))).toBe(false);
      expect(
        canConnectPort('vt-single', sender({ tab: { url: 'http://example.com/' } })),
      ).toBe(false);
    });
  });

  describe('parseSingleScanMessage / parseBatchScanMessage', () => {
    it('returns null for invalid wire messages', () => {
      expect(parseSingleScanMessage(null)).toBeNull();
      expect(parseSingleScanMessage({ type: 'NOPE' })).toBeNull();
      expect(parseSingleScanMessage({ type: 'SCAN_SINGLE', payload: 'x'.repeat(5000) })).toBeNull();

      expect(parseBatchScanMessage(undefined)).toBeNull();
      expect(parseBatchScanMessage({ type: 'SCAN_BATCH' })).toBeNull();
      expect(parseBatchScanMessage({ type: 'SCAN_BATCH', lines: ['ok', 'x'.repeat(5000)] })).toBeNull();
    });

    it('parses valid scan port requests', () => {
      expect(parseSingleScanMessage({ type: 'SCAN_SINGLE', payload: '1.1.1.1' })).toEqual({
        type: 'SCAN_SINGLE',
        payload: '1.1.1.1',
      });
      expect(parseBatchScanMessage({ type: 'SCAN_BATCH', lines: ['1.1.1.1', 'example.com'] })).toEqual({
        type: 'SCAN_BATCH',
        lines: ['1.1.1.1', 'example.com'],
      });
    });
  });

  describe('isTrustedContentSender', () => {
    it('accepts HTTPS tab senders and rejects HTTP tabs', () => {
      expect(isTrustedContentSender(sender({ tab: { url: 'https://example.com/' } }))).toBe(true);
      expect(isTrustedContentSender(sender({ tab: { url: 'http://example.com/' } }))).toBe(false);
      expect(isTrustedContentSender(sender({ url: `chrome-extension://${EXT_ID}/popup.html` }))).toBe(
        false,
      );
      expect(isTrustedContentSender(undefined)).toBe(false);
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
