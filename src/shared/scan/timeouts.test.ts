import { describe, expect, it } from 'vitest';

import {
  batchWallTimeoutMs,
  PEER_LOOKUP_TIMEOUT_MS,
  PHASE_B_TIMEOUT_MS,
} from './timeouts';

describe('batchWallTimeoutMs', () => {
  it('scales with line count up to PHASE_B × 4', () => {
    expect(batchWallTimeoutMs(1)).toBe(PEER_LOOKUP_TIMEOUT_MS);
    expect(batchWallTimeoutMs(2)).toBe(2 * PEER_LOOKUP_TIMEOUT_MS);
    expect(batchWallTimeoutMs(100)).toBe(PHASE_B_TIMEOUT_MS * 4);
  });
});
