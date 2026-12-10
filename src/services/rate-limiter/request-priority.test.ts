import { describe, expect, it } from 'vitest';

import {
  batchThrottlePriority,
  interactiveThrottlePriority,
} from './request-priority';

describe('request-priority', () => {
  it('assigns higher priority to interactive scans than batch', () => {
    expect(interactiveThrottlePriority()).toBeGreaterThan(batchThrottlePriority());
  });

  it('uses fixed batch and interactive priorities', () => {
    expect(batchThrottlePriority()).toBe(0);
    expect(interactiveThrottlePriority()).toBe(10);
  });
});