import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/i18n', () => {
  const t = (key: string, vars?: Record<string, string | number>) => {
    if (key === 'errorPeerTimeout') {
      return vars?.detail ? `timeout:${vars.detail}` : 'timeout';
    }
    if (key === 'abuseNotConfigured') {
      return 'not configured';
    }
    if (key === 'usomLookupFailed') {
      return 'usom failed';
    }
    if (key === 'errorScanFailed') {
      return 'scan failed';
    }
    return key;
  };
  return {
    t,
    resolveErrorMessage: (
      source:
        | { errorKey?: string; errorVars?: Record<string, string | number>; error?: string }
        | string
        | null
        | undefined,
    ) => {
      if (source && typeof source === 'object') {
        if (source.errorKey) {
          const msg = t(source.errorKey, source.errorVars ?? {});
          if (msg && msg !== source.errorKey) {
            return msg;
          }
        }
        if (source.error) {
          return String(source.error);
        }
      }
      if (typeof source === 'string' && source) {
        return source;
      }
      return t('errorScanFailed');
    },
  };
});

import { peerErrorMessage } from './peer-error-message';

describe('peerErrorMessage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns empty for missing bag', () => {
    expect(peerErrorMessage(undefined)).toBe('');
  });

  it('resolves specials before errorKey', () => {
    expect(
      peerErrorMessage(
        { error: 'not_configured', errorKey: 'errorPeerTimeout' },
        { specials: { not_configured: 'abuseNotConfigured' } },
      ),
    ).toBe('not configured');
  });

  it('resolves errorKey with vars', () => {
    expect(
      peerErrorMessage({ errorKey: 'errorPeerTimeout', errorVars: { detail: 'x' } }),
    ).toBe('timeout:x');
  });

  it('falls back to raw error then fallbackKey', () => {
    expect(peerErrorMessage({ error: 'raw' })).toBe('raw');
    expect(peerErrorMessage({}, { fallbackKey: 'usomLookupFailed' })).toBe('usom failed');
  });
});
