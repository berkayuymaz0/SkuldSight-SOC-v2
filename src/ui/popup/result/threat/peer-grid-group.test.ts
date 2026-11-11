import { describe, expect, it } from 'vitest';
import {
  classifyPeerForGrid,
  groupPeersForGrid,
  type PeerGridEntry,
} from './peer-grid-group';

describe('classifyPeerForGrid', () => {
  it('hides when applies is false', () => {
    expect(classifyPeerForGrid({ applies: false, status: 'ok' })).toBe('hidden');
  });

  it('hides disabled and skipped', () => {
    expect(classifyPeerForGrid({ applies: true, status: 'disabled' })).toBe('hidden');
    expect(classifyPeerForGrid({ applies: true, status: 'skipped' })).toBe('hidden');
  });

  it('classifies error before pending', () => {
    expect(classifyPeerForGrid({ applies: true, status: 'error', pending: true })).toBe('error');
  });

  it('classifies pending', () => {
    expect(classifyPeerForGrid({ applies: true, status: 'pending' })).toBe('pending');
    expect(classifyPeerForGrid({ applies: true, status: 'ok', pending: true })).toBe('pending');
  });

  it('classifies hostile and clean', () => {
    expect(classifyPeerForGrid({ applies: true, status: 'ok', isHostile: true })).toBe('hostile');
    expect(classifyPeerForGrid({ applies: true, status: 'ok', isHostile: false })).toBe('clean');
  });
});

describe('groupPeersForGrid', () => {
  it('orders every provider individually: hostile, error, pending, then clean', () => {
    const entries: PeerGridEntry[] = [
      { id: 'vt', bucket: 'pending', order: 10 },
      { id: 'abuse', bucket: 'hostile', order: 20, chipLevel: 'malicious' },
      { id: 'usom', bucket: 'clean', order: 30 },
      { id: 'x', bucket: 'error', order: 15 },
      { id: 'y', bucket: 'hidden', order: 5 },
    ];
    const g = groupPeersForGrid(entries);
    expect(g.primary).toEqual(['abuse', 'x', 'vt']);
    expect(g.clean).toEqual(['usom']);
    expect(g.flatGrid).toEqual(['abuse', 'x', 'vt', 'usom']);
    expect(g.cleanGroupIds).toEqual([]);
    expect(g.visible).toEqual(['abuse', 'x', 'vt', 'usom']);
    expect(g.hostileCount).toBe(1);
    expect(g.maliciousCount).toBe(1);
    expect(g.suspiciousCount).toBe(0);
    expect(g.errorCount).toBe(1);
    expect(g.pendingCount).toBe(1);
    expect(g.cleanCount).toBe(1);
    expect(g.allClean).toBe(false);
  });

  it('preserves catalog order within a bucket', () => {
    const entries: PeerGridEntry[] = [
      { id: 'usom', bucket: 'hostile', order: 30, chipLevel: 'malicious' },
      { id: 'vt', bucket: 'hostile', order: 10, chipLevel: 'suspicious' },
      { id: 'abuse', bucket: 'hostile', order: 20, chipLevel: 'malicious' },
    ];
    const g = groupPeersForGrid(entries);
    expect(g.primary).toEqual(['vt', 'abuse', 'usom']);
    expect(g.maliciousCount).toBe(2);
    expect(g.suspiciousCount).toBe(1);
  });

  it('puts all clean peers on flatGrid and empties cleanGroup when allClean', () => {
    const entries: PeerGridEntry[] = [
      { id: 'vt', bucket: 'clean', order: 10 },
      { id: 'usom', bucket: 'clean', order: 30 },
      { id: 'abuse', bucket: 'hidden', order: 20 },
    ];
    const g = groupPeersForGrid(entries);
    expect(g.allClean).toBe(true);
    expect(g.primary).toEqual([]);
    expect(g.clean).toEqual(['vt', 'usom']);
    expect(g.flatGrid).toEqual(['vt', 'usom']);
    expect(g.cleanGroupIds).toEqual([]);
  });

  it('never collapses multiple clean providers into an aggregate clean row', () => {
    const entries: PeerGridEntry[] = [
      { id: 'vt', bucket: 'hostile', order: 10, chipLevel: 'malicious' },
      { id: 'abuse', bucket: 'clean', order: 20 },
      { id: 'urlscan', bucket: 'clean', order: 30 },
      { id: 'usom', bucket: 'clean', order: 40 },
    ];

    const g = groupPeersForGrid(entries);

    expect(g.flatGrid).toEqual(['vt', 'abuse', 'urlscan', 'usom']);
    expect(g.cleanGroupIds).toEqual([]);
    expect(g.cleanCount).toBe(3);
  });
});
