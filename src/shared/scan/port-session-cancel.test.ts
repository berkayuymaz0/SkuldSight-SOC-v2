import { describe, expect, it, vi } from 'vitest';

import { bumpSessionAndDisconnect } from './port-session-cancel';

describe('bumpSessionAndDisconnect', () => {
  it('bumps session before disconnecting the taken port', () => {
    const order: string[] = [];
    const port = {
      disconnect: vi.fn(() => {
        order.push('disconnect');
      }),
    };
    bumpSessionAndDisconnect({
      bumpSession: () => {
        order.push('bump');
      },
      takePort: () => {
        order.push('take');
        return port;
      },
    });
    expect(order).toEqual(['bump', 'take', 'disconnect']);
    expect(port.disconnect).toHaveBeenCalledTimes(1);
  });

  it('tolerates missing port after bump', () => {
    const bump = vi.fn();
    expect(() =>
      bumpSessionAndDisconnect({
        bumpSession: bump,
        takePort: () => null,
      }),
    ).not.toThrow();
    expect(bump).toHaveBeenCalledTimes(1);
  });
});
