import { afterEach, describe, expect, it, vi } from 'vitest';
import { logBackgroundError } from './log-background-error';

afterEach(() => vi.restoreAllMocks());
describe('background diagnostic privacy', () => {
  it('logs only a category and call-site context, never error material', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = Object.assign(new Error('secret URL https://example.com/?token=private'), {
      request: { headers: { 'API-Key': 'private-key' } }, cause: new Error('private-key'),
    });
    logBackgroundError('scan', error);
    logBackgroundError('scan', 'private-key');
    expect(log.mock.calls).toEqual([['[SkuldSight:scan]', 'Error'], ['[SkuldSight:scan]', 'Error']]);
  });
});
