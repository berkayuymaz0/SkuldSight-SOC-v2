import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  maybeNotifyQueueDepth,
  registerQueueNotifyHandler,
  resetQueueNotifyHandlerForTests,
} from '@/services/rate-limiter/notify-hook';

describe('notify-hook', () => {
  afterEach(() => {
    resetQueueNotifyHandlerForTests();
  });

  it('skips notification when waiting count is zero', () => {
    const fn = vi.fn();
    registerQueueNotifyHandler(fn);
    maybeNotifyQueueDepth('vt', 0);
    expect(fn).not.toHaveBeenCalled();
  });

  it('skips notification when no handler is registered', () => {
    expect(() => maybeNotifyQueueDepth('vt', 2)).not.toThrow();
  });

  it('notifies registered handler when queue has waiting work', () => {
    const fn = vi.fn();
    registerQueueNotifyHandler(fn);
    maybeNotifyQueueDepth('abuse', 4);
    expect(fn).toHaveBeenCalledWith('abuse', 4, 0);
  });
});
