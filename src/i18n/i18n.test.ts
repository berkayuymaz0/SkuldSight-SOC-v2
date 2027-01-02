// İlk dil seçimi, tarih yereli ve tekil/çoğul metin.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { messages, pluralKey, resolveUiLang, setLang, t, uiLocale } from './index';

const browserLang = vi.fn(() => 'en-US');
beforeEach(() => vi.stubGlobal('chrome', { i18n: { getUILanguage: browserLang } }));
afterEach(() => {
  vi.unstubAllGlobals();
  setLang('en');
});

it('follows the browser until the user has chosen', () => {
  browserLang.mockReturnValue('tr-TR');
  expect(resolveUiLang(undefined)).toBe('tr');
  expect(resolveUiLang('en')).toBe('en');
  browserLang.mockReturnValue('de');
  expect(resolveUiLang(undefined)).toBe('en');
});

it('writes dates in the UI language, with the region of a browser that speaks it', () => {
  browserLang.mockReturnValue('en-GB');
  setLang('en');
  expect(uiLocale()).toBe('en-GB');
  setLang('tr');
  expect(uiLocale()).toBe('tr');
});

it('uses the singular for exactly one', () => {
  expect(t(pluralKey('analysisFreshnessDays', 1), { n: 1 })).toBe('Last scanned 1 day ago');
  expect(t(pluralKey('analysisFreshnessDays', 0), { n: 0 })).toContain('0 days');
});

it('has the same keys in both languages', () => {
  expect(Object.keys(messages.tr).sort()).toEqual(Object.keys(messages.en).sort());
});
