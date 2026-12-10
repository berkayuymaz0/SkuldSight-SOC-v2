// LEGACY_FLAT_BRIDGE call-time reader (not frozen at import).

import { afterEach, describe, expect, it } from 'vitest';

import {
  isLegacyFlatBridgeEnabled,
  setLegacyFlatBridgeReaderForTests,
} from './legacy-flat-bridge';

describe('isLegacyFlatBridgeEnabled', () => {
  afterEach(() => {
    setLegacyFlatBridgeReaderForTests(null);
  });

  it('returns false by default (env unset)', () => {
    setLegacyFlatBridgeReaderForTests(() => false);
    expect(isLegacyFlatBridgeEnabled()).toBe(false);
  });

  it('returns true when reader says so at call time', () => {
    let enabled = false;
    setLegacyFlatBridgeReaderForTests(() => enabled);
    expect(isLegacyFlatBridgeEnabled()).toBe(false);
    enabled = true;
    expect(isLegacyFlatBridgeEnabled()).toBe(true);
  });
});
