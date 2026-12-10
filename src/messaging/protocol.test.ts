// Mesaj protokolü payload şemalarını ve parseMessagePayload doğrulamasını test eder.

import { describe, expect, it } from 'vitest';

import { MESSAGE_CONTEXT_MATRIX } from '@/messaging/sender-guards';
import {
  applyUiModePayloadSchema,
  getContentSettingsResponseSchema,
  hasApiKeyResponseSchema,
  historyEntrySchema,
  historyResponseSchema,
  parseMessagePayload,
  payloadSchemas,
  setContentPanelScalePayloadSchema,
  testConnectionResponseSchema,
  vtReanalyzePayloadSchema,
} from '@/messaging/protocol';

describe('messaging protocol', () => {
  it('preserves unknown batch counts across the SAVE_BATCH_HISTORY wire schema', () => {
    const parsed = parseMessagePayload('SAVE_BATCH_HISTORY', { summary: {
      id: 'batch-unknown', ts: 1, total: 3, counts: { clean: 1, unknown: 2 },
    } });
    expect(parsed).toMatchObject({ summary: { counts: { clean: 1, unknown: 2 } } });
  });
  it('parses HAS_API_KEY response including expired', () => {
    expect(
      hasApiKeyResponseSchema.parse({ ok: true, hasKey: true, expired: true }),
    ).toEqual({ ok: true, hasKey: true, expired: true });
  });
  it('keeps payloadSchemas aligned with MESSAGE_CONTEXT_MATRIX', () => {
    const schemaKeys = Object.keys(payloadSchemas).sort();
    const matrixKeys = Object.keys(MESSAGE_CONTEXT_MATRIX).sort();
    expect(schemaKeys).toEqual(matrixKeys);
    expect(schemaKeys).toContain('GET_CONTENT_SETTINGS');
    expect(schemaKeys).toContain('VT_REANALYZE');
    expect(schemaKeys).toContain('APPLY_UI_MODE');
    expect(schemaKeys).toContain('TEST_INTEGRATION_CONNECTION');
    expect(schemaKeys).toContain('RUN_INTEGRATION_LOOKUP');
    expect(schemaKeys).toContain('GET_URLSCAN_SCREENSHOT');
    expect(schemaKeys).toContain('SUBMIT_URLSCAN_SCAN');
    expect(schemaKeys).toContain('GET_URLSCAN_SCAN_RESULT');
    expect(schemaKeys).toContain('SET_CONTENT_PANEL_SCALE');
    expect(schemaKeys).toContain('OPEN_UI');
  });

  it('validates URLScan screenshot UUID payloads', () => {
    expect(
      parseMessagePayload('GET_URLSCAN_SCREENSHOT', {
        uuid: '0196d976-07f6-7aae-8a57-aa019145f31c',
      }),
    ).toBeTruthy();
    expect(() => parseMessagePayload('GET_URLSCAN_SCREENSHOT', { uuid: '../bad' })).toThrow();
  });

  it('validates URLScan scan submission and result payloads', () => {
    expect(
      parseMessagePayload('SUBMIT_URLSCAN_SCAN', {
        ioc: 'example.com',
        iocKind: 'domain',
      }),
    ).toEqual({ ioc: 'example.com', iocKind: 'domain' });
    expect(() =>
      parseMessagePayload('SUBMIT_URLSCAN_SCAN', {
        ioc: '1.1.1.1',
        iocKind: 'ip',
      }),
    ).toThrow();
    expect(
      parseMessagePayload('GET_URLSCAN_SCAN_RESULT', {
        uuid: '0196d976-07f6-7aae-8a57-aa019145f31c',
      }),
    ).toBeTruthy();
  });

  it('parses OPEN_UI empty payload', () => {
    expect(parseMessagePayload('OPEN_UI', undefined)).toBeUndefined();
  });

  it('accepts only bounded scorecard scales', () => {
    expect(parseMessagePayload('SET_CONTENT_PANEL_SCALE', { scale: 1.4 })).toEqual({ scale: 1.4 });
    expect(setContentPanelScalePayloadSchema.safeParse({ scale: 0.74 }).success).toBe(false);
    expect(setContentPanelScalePayloadSchema.safeParse({ scale: 2.01 }).success).toBe(false);
    expect(setContentPanelScalePayloadSchema.safeParse({ scale: '1.2' }).success).toBe(false);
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

  it('accepts nullish GET_VT_QUOTAS payloads and caps apiKey length', () => {
    expect(parseMessagePayload('GET_VT_QUOTAS', undefined)).toBeUndefined();
    expect(parseMessagePayload('GET_VT_QUOTAS', null)).toBeNull();
    expect(parseMessagePayload('GET_VT_QUOTAS', {})).toEqual({});
    expect(parseMessagePayload('GET_VT_QUOTAS', { apiKey: 'abc' })).toEqual({ apiKey: 'abc' });
    expect(() => parseMessagePayload('GET_VT_QUOTAS', { apiKey: 'x'.repeat(513) })).toThrow();
  });

  it('accepts TEST_INTEGRATION_CONNECTION errorKey on the response schema', () => {
    expect(
      testConnectionResponseSchema.safeParse({
        ok: false,
        error: 'request_failed',
        detail: 'errorOtxUnavailable',
        errorKey: 'errorOtxUnavailable',
      }).success,
    ).toBe(true);
    expect(() =>
      parseMessagePayload('TEST_INTEGRATION_CONNECTION', {
        integrationId: 'otx',
        apiKey: 'y'.repeat(513),
      }),
    ).toThrow();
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

  it('validates getContentSettingsResponseSchema shape', () => {
    const parsed = getContentSettingsResponseSchema.parse({
      ok: true,
      settings: { vtUiLang: 'en', vtContentIocBadges: true },
    });

    expect(parsed.ok).toBe(true);
    expect(parsed.settings.vtUiLang).toBe('en');
  });

  it('accepts unnormalized content settings prefs for soft Zod wire', () => {
    const parsed = getContentSettingsResponseSchema.safeParse({
      ok: true,
      settings: {
        vtContentIocListMode: 'nope',
        vtContentIocDensity: 'loud',
        vtContentIocChip: 'always',
        vtContentPanelScale: '1.35',
      },
    });
    expect(parsed.success).toBe(true);
  });

  it('validates historyResponseSchema shape used by GET_RECENT_HISTORY / GET_BATCH_HISTORY', () => {
    // Response shape is `{ entries }`, not the legacy `{ items }` — see MESAJLASMA.md.
    const parsed = historyResponseSchema.parse({
      entries: [
        {
          ts: 1700000000000,
          ioc: '8.8.8.8',
          kind: 'ip',
          presentation: {
            ioc: '8.8.8.8',
            iocKind: 'ip',
            ok: true,
            cards: [{ id: 'vt', status: 'ok', extra: 'passthrough-ok' }],
          },
        },
      ],
    });

    expect(parsed.entries).toHaveLength(1);
    expect(parsed.entries[0]?.presentation?.cards?.[0]?.id).toBe('vt');
  });

  it('rejects historyResponseSchema payloads missing entries', () => {
    expect(historyResponseSchema.safeParse({ items: [] }).success).toBe(false);
    expect(historyResponseSchema.safeParse({}).success).toBe(false);
  });

  it('allows historyResponseSchema entries with only the required ts field', () => {
    expect(historyResponseSchema.safeParse({ entries: [{ ts: 0 }] }).success).toBe(true);
  });

  it('requires presentation.cards[].id when cards are present', () => {
    expect(
      historyEntrySchema.safeParse({
        ts: 1,
        presentation: { cards: [{ status: 'ok' }] },
      }).success,
    ).toBe(false);
    expect(
      historyEntrySchema.safeParse({
        ts: 1,
        presentation: { cards: [{ id: 'vt', status: 'ok' }] },
      }).success,
    ).toBe(true);
  });
});
