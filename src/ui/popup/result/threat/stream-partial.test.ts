import { describe, expect, it } from 'vitest';

import { peerBodiesForStream } from './render-context';

describe('peerBodiesForStream', () => {
  it('shows only selected peer bodies while streaming', () => {
    expect(peerBodiesForStream(true)).toBe('selected');
  });

  it('shows all peer bodies when complete or unset', () => {
    expect(peerBodiesForStream(false)).toBe('all');
    expect(peerBodiesForStream()).toBe('all');
  });
});