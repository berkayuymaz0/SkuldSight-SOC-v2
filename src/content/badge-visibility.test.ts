import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isPointInViewport, isPointOverAnchor, isRectInViewport } from '@/content/badge-visibility';
import { pickFirstRenderableRect, scheduleBadgeSync } from '@/content/observe';
import { applyBadgeRiskStateForAll } from '@/content/page-ioc';
import {
  cs,
  pruneHiddenHits,
  removeHit,
  canAcceptMoreBadgesNow,
  MAX_BADGES,
  type IocHit,
} from '@/content/state';

function mockRect(
  left: number,
  top: number,
  width: number,
  height: number,
): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function mockElement(overrides: Partial<Element> = {}): Element {
  return {
    closest: () => null,
    contains: () => false,
    ...overrides,
  } as unknown as Element;
}

describe('isRectInViewport', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { innerWidth: 800, innerHeight: 600 });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns true when rect intersects viewport', () => {
    expect(isRectInViewport(mockRect(10, 10, 20, 12))).toBe(true);
  });

  it('returns false when rect is fully above viewport', () => {
    expect(isRectInViewport(mockRect(10, -50, 20, 12))).toBe(false);
  });

  it('returns false when rect is fully below viewport', () => {
    expect(isRectInViewport(mockRect(10, 620, 20, 12))).toBe(false);
  });

  it('returns false when rect is fully left of viewport', () => {
    expect(isRectInViewport(mockRect(-40, 10, 20, 12))).toBe(false);
  });

  it('returns false when rect is fully right of viewport', () => {
    expect(isRectInViewport(mockRect(820, 10, 20, 12))).toBe(false);
  });

  it('respects margin when rect is near top edge', () => {
    expect(isRectInViewport(mockRect(10, 2, 20, 12), 4)).toBe(true);
    expect(isRectInViewport(mockRect(10, 2, 20, 1), 4)).toBe(false);
  });
});

describe('isPointInViewport', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { innerWidth: 800, innerHeight: 600 });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns true for a point inside the viewport', () => {
    expect(isPointInViewport(400, 300)).toBe(true);
  });

  it('returns false when point is outside top edge', () => {
    expect(isPointInViewport(400, -1)).toBe(false);
  });

  it('returns false when point is outside bottom edge', () => {
    expect(isPointInViewport(400, 601)).toBe(false);
  });

  it('respects inset boundaries', () => {
    expect(isPointInViewport(5, 5, 5)).toBe(true);
    expect(isPointInViewport(4, 5, 5)).toBe(false);
    expect(isPointInViewport(795, 595, 5)).toBe(true);
    expect(isPointInViewport(796, 595, 5)).toBe(false);
  });
});

describe('isPointOverAnchor', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      getComputedStyle: () => ({ position: 'static' }),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns true when anchor is in the elementsFromPoint stack', () => {
    const anchor = mockElement();
    vi.stubGlobal('document', {
      elementsFromPoint: () => [anchor],
    });
    expect(isPointOverAnchor(anchor, 10, 10)).toBe(true);
  });

  it('returns true for elements sharing the same td container', () => {
    const td = mockElement();
    const syntax = mockElement({
      closest: (sel: string) => (sel.includes('td') ? td : null),
    });
    const anchor = mockElement({
      closest: (sel: string) => (sel.includes('td') ? td : null),
    });
    vi.stubGlobal('document', {
      elementsFromPoint: () => [syntax],
    });
    expect(isPointOverAnchor(anchor, 10, 10)).toBe(true);
  });

  it('returns false when sticky header occludes the point', () => {
    const anchor = mockElement();
    const header = mockElement({
      getBoundingClientRect: () => mockRect(0, 0, 800, 60),
    });
    vi.stubGlobal('window', {
      getComputedStyle: () => ({ position: 'sticky' }),
    });
    vi.stubGlobal('document', {
      elementsFromPoint: () => [header, anchor],
    });
    expect(isPointOverAnchor(anchor, 10, 20)).toBe(false);
  });

  it('ignores extension overlay elements before anchor in stack', () => {
    const anchor = mockElement();
    const overlayChild = mockElement({
      closest: (sel: string) => (sel.includes('data-vt-badge-overlay') ? mockElement() : null),
    });
    vi.stubGlobal('document', {
      elementsFromPoint: () => [overlayChild, anchor],
    });
    expect(isPointOverAnchor(anchor, 10, 10)).toBe(true);
  });
});

describe('removeHit', () => {
  afterEach(() => {
    cs.iocHits.length = 0;
  });

  it('removes badge element and hit from registry', () => {
    const remove = vi.fn();
    const badge = { remove, hidden: false } as unknown as HTMLButtonElement;
    const hit: IocHit = {
      textNode: {} as Text,
      start: 0,
      end: 16,
      kind: 'domain',
      value: 'evil.example.com',
      badge,
      snapshot: 'evil.example.com',
    };
    cs.iocHits.push(hit);

    removeHit(hit);

    expect(cs.iocHits).toHaveLength(0);
    expect(remove).toHaveBeenCalledOnce();
  });
});

describe('pruneHiddenHits', () => {
  afterEach(() => {
    cs.iocHits.length = 0;
  });

  it('removes only hidden hits from registry', () => {
    const hiddenBadge = { remove: vi.fn(), hidden: true } as unknown as HTMLButtonElement;
    const visibleBadge = { remove: vi.fn(), hidden: false } as unknown as HTMLButtonElement;
    const hiddenHit: IocHit = {
      textNode: {} as Text,
      start: 0,
      end: 8,
      kind: 'domain',
      value: 'hidden.io',
      badge: hiddenBadge,
      snapshot: 'hidden.io',
    };
    const visibleHit: IocHit = {
      textNode: {} as Text,
      start: 0,
      end: 9,
      kind: 'domain',
      value: 'visible.io',
      badge: visibleBadge,
      snapshot: 'visible.io',
    };
    cs.iocHits.push(hiddenHit, visibleHit);

    pruneHiddenHits();

    expect(cs.iocHits).toHaveLength(1);
    expect(cs.iocHits[0]).toBe(visibleHit);
    expect(hiddenBadge.remove).toHaveBeenCalledOnce();
    expect(visibleBadge.remove).not.toHaveBeenCalled();
  });
});

describe('canAcceptMoreBadgesNow', () => {
  afterEach(() => {
    cs.iocHits.length = 0;
  });

  it('prunes hidden hits when at cap to free slots', () => {
    const hiddenBadge = { remove: vi.fn(), hidden: true } as unknown as HTMLButtonElement;
    for (let i = 0; i < MAX_BADGES; i++) {
      cs.iocHits.push({
        textNode: {} as Text,
        start: 0,
        end: 1,
        kind: 'domain',
        value: `h${i}.io`,
        badge: hiddenBadge,
        snapshot: `h${i}.io`,
      });
    }
    expect(canAcceptMoreBadgesNow()).toBe(true);
    expect(cs.iocHits).toHaveLength(0);
  });
});

describe('pickFirstRenderableRect', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      innerWidth: 800,
      innerHeight: 600,
      getComputedStyle: () => ({
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        overflow: 'visible',
        overflowX: 'visible',
        overflowY: 'visible',
        position: 'static',
      }),
    });
    vi.stubGlobal('document', {
      documentElement: {},
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function connectedParent(): Element {
    return {
      closest: () => null,
      contains: () => false,
      parentElement: null,
      isConnected: true,
    } as unknown as Element;
  }

  it('returns the first non-empty renderable rect', () => {
    const parent = connectedParent();
    const textNode = { parentElement: parent, isConnected: true } as unknown as Text;
    // Stay below STICKY_EXPOSE_ZONE_PX so exposure sampling is skipped.
    const first = mockRect(10, 200, 40, 12);
    const second = mockRect(10, 240, 40, 12);
    expect(pickFirstRenderableRect(textNode, [first, second])).toBe(first);
  });

  it('skips empty rects before picking a renderable one', () => {
    const parent = connectedParent();
    const textNode = { parentElement: parent, isConnected: true } as unknown as Text;
    const empty = mockRect(10, 200, 0, 0);
    const next = mockRect(12, 220, 30, 10);
    expect(pickFirstRenderableRect(textNode, [empty, next])).toBe(next);
  });
});

describe('scheduleBadgeSync', () => {
  afterEach(() => {
    cs.iocHits.length = 0;
    cs.badgeSyncRafId = null;
    cs.contentIocBadgesEnabled = true;
    vi.unstubAllGlobals();
  });

  it('coalesces repeated schedules by cancelling the prior rAF', () => {
    let nextId = 1;
    const raf = vi.fn(() => nextId++);
    const cancel = vi.fn();
    vi.stubGlobal('window', {
      requestAnimationFrame: raf,
      cancelAnimationFrame: cancel,
    });
    cs.iocHits.push({
      textNode: {} as Text,
      start: 0,
      end: 4,
      kind: 'domain',
      value: 'a.io',
      badge: { remove: vi.fn(), hidden: false } as unknown as HTMLButtonElement,
      snapshot: 'a.io',
    });

    scheduleBadgeSync();
    expect(raf).toHaveBeenCalledTimes(1);
    expect(cs.badgeSyncRafId).toBe(1);

    scheduleBadgeSync();
    expect(cancel).toHaveBeenCalledWith(1);
    expect(raf).toHaveBeenCalledTimes(2);
    expect(cs.badgeSyncRafId).toBe(2);
  });
});

describe('applyBadgeRiskStateForAll', () => {
  afterEach(() => {
    cs.iocHits.length = 0;
  });

  function mockRiskBadge(): HTMLButtonElement & {
    risk: string | null;
  } {
    const classes = new Set<string>(['vt-domain-badge', 'vt-badge-pending']);
    const badge = {
      risk: null as string | null,
      setAttribute(name: string, value: string) {
        if (name === 'data-vt-risk') {
          badge.risk = value;
        }
      },
      classList: {
        remove: (c: string) => {
          classes.delete(c);
        },
        contains: (c: string) => classes.has(c),
        add: (c: string) => {
          classes.add(c);
        },
      },
      querySelector: () => null,
    };
    return badge as unknown as HTMLButtonElement & { risk: string | null };
  }

  it('updates only matching iocHits badges', () => {
    const matchA = mockRiskBadge();
    const matchB = mockRiskBadge();
    const otherValue = mockRiskBadge();
    cs.iocHits.push(
      {
        textNode: {} as Text,
        start: 0,
        end: 5,
        kind: 'domain',
        value: 'evil.io',
        badge: matchA,
        snapshot: 'evil.io',
      },
      {
        textNode: {} as Text,
        start: 0,
        end: 5,
        kind: 'domain',
        value: 'EVIL.IO',
        badge: matchB,
        snapshot: 'EVIL.IO',
      },
      {
        textNode: {} as Text,
        start: 0,
        end: 5,
        kind: 'domain',
        value: 'other.io',
        badge: otherValue,
        snapshot: 'other.io',
      },
    );

    applyBadgeRiskStateForAll('domain', 'evil.io', {
      ok: true,
      threatLevel: 'malicious',
    } as never);

    expect(matchA.risk).toBe('malicious');
    expect(matchB.risk).toBe('malicious');
    expect(otherValue.risk).toBeNull();
  });
});
