// provider-error timeout mapping

import { describe, expect, it } from 'vitest';

import { isLookupTimeoutError, toLookupError } from '@/core/integrations/provider-error';

describe('toLookupError', () => {
  it('maps TimeoutError to errorPeerTimeout', () => {
    const err = new Error('aborted');
    err.name = 'TimeoutError';
    expect(toLookupError(err).errorKey).toBe('errorPeerTimeout');
    expect(isLookupTimeoutError(err)).toBe(true);
  });

  it('maps AbortError with timeout message', () => {
    const err = new Error('The operation was aborted due to timeout');
    err.name = 'AbortError';
    expect(toLookupError(err).errorKey).toBe('errorPeerTimeout');
  });

  it('preserves existing errorKey', () => {
    const err = Object.assign(new Error('x'), {
      name: 'TimeoutError',
      errorKey: 'errorCustom',
    });
    expect(toLookupError(err).errorKey).toBe('errorCustom');
  });
});
