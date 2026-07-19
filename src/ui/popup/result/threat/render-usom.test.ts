// USOM kart görünürlük kuralları.

import { describe, expect, it } from 'vitest';

import { shouldShowUsomCard } from './render-usom';

describe('shouldShowUsomCard', () => {
  it('hides when peer slot is disabled', () => {
    expect(
      shouldShowUsomCard({
        ok: true,
        iocKind: 'domain',
        peerSlots: { usom: { status: 'disabled' } },
      }),
    ).toBe(false);
  });

  it('shows checking state only while async peers pending', () => {
    expect(
      shouldShowUsomCard({
        ok: true,
        iocKind: 'ip',
        asyncPeersPending: true,
      }),
    ).toBe(true);
  });

  it('hides on recent/history without usom data or pending flag', () => {
    expect(
      shouldShowUsomCard({
        ok: true,
        iocKind: 'url',
        ioc: 'https://example.com/',
      }),
    ).toBe(false);
  });

  it('shows when usom payload exists', () => {
    expect(
      shouldShowUsomCard({
        ok: true,
        iocKind: 'domain',
        usom: { ok: true, listed: false },
      }),
    ).toBe(true);
  });
});
