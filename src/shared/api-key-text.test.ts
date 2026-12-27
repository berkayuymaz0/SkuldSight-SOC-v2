import { expect, it } from 'vitest';

import { cleanApiKey, isSendableKey } from './api-key-text';

it('drops what copying adds and refuses what a header cannot carry', () => {
  expect(cleanApiKey(' abc\u200b123\ufeff\n')).toBe('abc123');
  expect(isSendableKey('abc123')).toBe(true);
  expect(isSendableKey('abcş123')).toBe(false);
  expect(isSendableKey('')).toBe(false);
});
