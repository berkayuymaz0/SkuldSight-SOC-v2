// Mesaj protokolü payload şemalarını ve parseMessagePayload doğrulamasını test eder.

import { describe, expect, it } from 'vitest';

import {
  applyUiModePayloadSchema,
  enrichUsomForIocPayloadSchema,
  getContentSettingsResponseSchema,
  parseMessagePayload,
  payloadSchemas,
  vtReanalyzePayloadSchema,
} from '@/messaging/protocol';

describe('messaging protocol', () => {
  it('defines a payload schema for every background message type', () => {
    const types = Object.keys(payloadSchemas) as Array<keyof typeof payloadSchemas>;
    expect(types).toContain('GET_CONTENT_SETTINGS');
    expect(types).toContain('VT_REANALYZE');
    expect(types).toContain('APPLY_UI_MODE');
    expect(types.length).toBe(20);
  });

  it('parses VT_REANALYZE payloads via parseMessagePayload', () => {
    const payload = parseMessagePayload('VT_REANALYZE', {
      iocKind: 'ip',
      ioc: '8.8.8.8',
      waitForCompletion: true,
    });

    expect(payload).toEqual({
      iocKind: 'ip',
      ioc: '8.8.8.8',
      waitForCompletion: true,
    });
  });

  it('accepts optional undefined payloads for GET_CONTENT_SETTINGS', () => {
    expect(parseMessagePayload('GET_CONTENT_SETTINGS', undefined)).toBeUndefined();
    expect(parseMessagePayload('GET_QUEUE', undefined)).toBeUndefined();
  });

  it('rejects invalid APPLY_UI_MODE payloads', () => {
    expect(() => parseMessagePayload('APPLY_UI_MODE', { mode: 'invalid' })).toThrow();
    expect(() => parseMessagePayload('APPLY_UI_MODE', {})).toThrow();
  });

  it('validates vtReanalyzePayloadSchema required fields', () => {
    expect(
      vtReanalyzePayloadSchema.safeParse({ iocKind: 'domain', ioc: 'example.com' }).success,
    ).toBe(true);
    expect(vtReanalyzePayloadSchema.safeParse({ iocKind: 'ip', ioc: '' }).success).toBe(false);
  });

  it('validates applyUiModePayloadSchema enum', () => {
    expect(applyUiModePayloadSchema.safeParse({ mode: 'popup' }).success).toBe(true);
    expect(applyUiModePayloadSchema.safeParse({ mode: 'sidepanel' }).success).toBe(true);
  });

  it('validates enrichUsomForIocPayloadSchema required fields', () => {
    expect(
      enrichUsomForIocPayloadSchema.safeParse({
        ioc: 'createmal.digital',
        iocKind: 'domain',
      }).success,
    ).toBe(true);
    expect(enrichUsomForIocPayloadSchema.safeParse({ ioc: '', iocKind: 'domain' }).success).toBe(false);
  });

  it('validates getContentSettingsResponseSchema shape', () => {
    const parsed = getContentSettingsResponseSchema.parse({
      ok: true,
      settings: { vtUiLang: 'en', vtContentIocBadges: true },
    });

    expect(parsed.ok).toBe(true);
    expect(parsed.settings.vtUiLang).toBe('en');
  });
});
