import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isPointInViewport, isRectInViewport } from '@/content/badge-visibility';
import { findMarkAtTextOffset } from '@/content/highlight/hit-test';
import {
  canAcceptMoreMarksNow,
  clearAllMarks,
  ensureMarkBudget,
  moveMarkState,
  moveMarksForValue,
  pruneDetachedMarks,
  pruneOffscreenMarks,
  reclaimMarkBudget,
  removeMark,
} from '@/content/highlight/marks';
import { applyMarkRiskStateForAll } from '@/content/page-ioc';
import { cs, MAX_MARKS, type IocMark } from '@/content/state';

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

function mockMark(overrides: Partial<IocMark> = {}): IocMark {
  const range = {
    delete: vi.fn(),
  } as unknown as Range;
  return {
    textNode: { isConnected: true } as Text,
    start: 0,
    end: 8,
    kind: 'domain',
    value: 'evil.io',
    snapshot: 'evil.io',
    range,
    state: 'pending',
    ...overrides,
  };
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

  it('grows the viewport by the margin, so edge rows count', () => {
    expect(isRectInViewport(mockRect(10, 2, 20, 1), 4)).toBe(true);
    expect(isRectInViewport(mockRect(10, 602, 20, 12), 4)).toBe(true);
    expect(isRectInViewport(mockRect(10, 605, 20, 12), 4)).toBe(false);
    expect(isRectInViewport(mockRect(10, -20, 20, 12), 4)).toBe(false);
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

  it('respects inset boundaries', () => {
    expect(isPointInViewport(5, 5, 5)).toBe(true);
    expect(isPointInViewport(4, 5, 5)).toBe(false);
  });
});

describe('findMarkAtTextOffset', () => {
  it('returns the mark covering the caret offset', () => {
    const textNode = {} as Text;
    const marks = [
      mockMark({ textNode, start: 0, end: 4, value: 'evil' }),
      mockMark({ textNode, start: 5, end: 12, value: 'example' }),
    ];
    expect(findMarkAtTextOffset(textNode, 2, marks)?.value).toBe('evil');
    expect(findMarkAtTextOffset(textNode, 3, marks)?.value).toBe('evil');
    expect(findMarkAtTextOffset(textNode, 4, marks)).toBeNull(); // exclusive end
    expect(findMarkAtTextOffset(textNode, 5, marks)?.value).toBe('example');
    expect(findMarkAtTextOffset(textNode, 13, marks)).toBeNull();
  });
});

describe('mark lifecycle', () => {
  afterEach(() => {
    clearAllMarks();
  });

  it('removeMark drops the entry from the registry', () => {
    const mark = mockMark();
    cs.iocMarks.push(mark);
    removeMark(mark);
    expect(cs.iocMarks).toHaveLength(0);
  });

  it('moveMarkState updates the mark state field', () => {
    const mark = mockMark({ state: 'pending' });
    cs.iocMarks.push(mark);
    moveMarkState(mark, 'malicious');
    expect(mark.state).toBe('malicious');
  });

  it('moveMarksForValue updates matching marks only', () => {
    const a = mockMark({ value: 'evil.io', state: 'pending' });
    const b = mockMark({ value: 'EVIL.IO', state: 'pending' });
    const c = mockMark({ value: 'other.io', state: 'pending' });
    cs.iocMarks.push(a, b, c);
    moveMarksForValue('domain', 'evil.io', 'clean');
    expect(a.state).toBe('clean');
    expect(b.state).toBe('clean');
    expect(c.state).toBe('pending');
  });

  it('resetAllMarkStatesToPending restores verdict colors', async () => {
    const { resetAllMarkStatesToPending } = await import('@/content/highlight/marks');
    const a = mockMark({ value: 'evil.io', state: 'malicious' });
    const b = mockMark({ value: 'ok.io', state: 'clean' });
    cs.iocMarks.push(a, b);
    resetAllMarkStatesToPending();
    expect(a.state).toBe('pending');
    expect(b.state).toBe('pending');
  });

  it('pruneDetachedMarks removes disconnected text nodes', () => {
    const live = mockMark({
      textNode: { isConnected: true } as Text,
      value: 'live.io',
    });
    const dead = mockMark({
      textNode: { isConnected: false } as Text,
      value: 'dead.io',
    });
    cs.iocMarks.push(live, dead);
    pruneDetachedMarks();
    expect(cs.iocMarks).toHaveLength(1);
    expect(cs.iocMarks[0]).toBe(live);
  });

  it('ensureMarkBudget / reclaimMarkBudget prunes detached marks at capacity', () => {
    for (let i = 0; i < MAX_MARKS; i++) {
      cs.iocMarks.push(
        mockMark({
          textNode: { isConnected: false } as Text,
          value: `h${i}.io`,
          snapshot: `h${i}.io`,
        }),
      );
    }
    expect(canAcceptMoreMarksNow()).toBe(false);
    expect(ensureMarkBudget()).toBe(true);
    expect(cs.iocMarks).toHaveLength(0);
    reclaimMarkBudget();
    expect(canAcceptMoreMarksNow()).toBe(true);
  });

  it('pruneOffscreenMarks drops marks outside the viewport', () => {
    vi.stubGlobal('window', { innerWidth: 800, innerHeight: 600 });
    const onscreen = mockMark({
      value: 'on.io',
      range: {
        getClientRects: () => [mockRect(10, 10, 40, 12)],
      } as unknown as Range,
    });
    const offscreen = mockMark({
      value: 'off.io',
      range: {
        getClientRects: () => [mockRect(10, 2000, 40, 12)],
      } as unknown as Range,
    });
    cs.iocMarks.push(onscreen, offscreen);
    expect(pruneOffscreenMarks(0)).toBe(1);
    expect(cs.iocMarks).toHaveLength(1);
    expect(cs.iocMarks[0]).toBe(onscreen);
    vi.unstubAllGlobals();
  });
});

describe('applyMarkRiskStateForAll', () => {
  afterEach(() => {
    clearAllMarks();
  });

  it('moves matching marks to the verdict state', () => {
    const matchA = mockMark({ value: 'evil.io', state: 'pending' });
    const matchB = mockMark({ value: 'EVIL.IO', state: 'pending' });
    const other = mockMark({ value: 'other.io', state: 'pending' });
    cs.iocMarks.push(matchA, matchB, other);

    applyMarkRiskStateForAll('domain', 'evil.io', {
      ok: true,
      threatLevel: 'malicious',
    } as never);

    expect(matchA.state).toBe('malicious');
    expect(matchB.state).toBe('malicious');
    expect(other.state).toBe('pending');
  });
});

describe('chipPosition', () => {
  it('sits above the end of the IoC, or below it at the top edge', async () => {
    const { chipPosition } = await import('@/content/highlight/hover-chip');
    expect(chipPosition({ top: 100, bottom: 116, right: 300 }, 800)).toEqual({ left: 278, top: 78 });
    expect(chipPosition({ top: 5, bottom: 21, right: 300 }, 800)).toEqual({ left: 278, top: 21 });
    expect(chipPosition({ top: 100, bottom: 116, right: 900 }, 800).left).toBe(774);
    expect(chipPosition({ top: 100, bottom: 116, right: 10 }, 800).left).toBe(4);
  });
});

describe('textNodePlacement', () => {
  it('tells text on screen from text just outside it', async () => {
    const { textNodePlacement } = await import('@/content/badge-visibility');
    vi.stubGlobal('window', { innerWidth: 800, innerHeight: 600, getComputedStyle: () => ({}) });
    const at = (top: number) => {
      vi.stubGlobal('document', { createRange: () => ({
        selectNodeContents: () => {}, getClientRects: () => [mockRect(10, top, 40, 12)] }) });
      return textNodePlacement({ isConnected: true, parentElement: { parentElement: null } } as unknown as Text, 200);
    };
    expect([at(1), at(700), at(900)]).toEqual(['visible', 'near', null]);
    vi.unstubAllGlobals();
  });
});

describe('isPointerOverChipAffordance', () => {
  afterEach(() => {
    cs.hoverChip = null;
    cs.hoverChipMark = null;
  });

  it('returns true when pointer is on the chip rect', async () => {
    const { isPointerOverChipAffordance } = await import('@/content/highlight/hover-chip');
    cs.hoverChip = {
      hidden: false,
      getBoundingClientRect: () => mockRect(100, 50, 24, 18),
    } as unknown as HTMLButtonElement;
    expect(isPointerOverChipAffordance(110, 55)).toBe(true);
    expect(isPointerOverChipAffordance(10, 10)).toBe(false);
  });

  it('returns false when chip is hidden', async () => {
    const { isPointerOverChipAffordance } = await import('@/content/highlight/hover-chip');
    cs.hoverChip = {
      hidden: true,
      getBoundingClientRect: () => mockRect(100, 50, 24, 18),
    } as unknown as HTMLButtonElement;
    expect(isPointerOverChipAffordance(110, 55)).toBe(false);
  });
});

describe('pointHitsMarkRect / markAtPoint', () => {
  afterEach(() => {
    clearAllMarks();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('hits a mark via range client rects without caret API', async () => {
    const { markAtPoint, pointHitsMarkRect } = await import('@/content/highlight/hit-test');
    const parent = {} as Element;
    const textNode = {
      isConnected: true,
      parentElement: parent,
      parentNode: parent,
    } as unknown as Text;
    const mark = mockMark({
      value: 'evil.io',
      textNode,
      range: {
        getClientRects: () => [mockRect(40, 40, 80, 14)],
      } as unknown as Range,
    });
    cs.iocMarks.push(mark);
    vi.stubGlobal('document', {
      elementFromPoint: () => parent,
      elementsFromPoint: () => [parent],
      caretPositionFromPoint: undefined,
      caretRangeFromPoint: undefined,
    });
    expect(pointHitsMarkRect(mark, 50, 45)).toBe(true);
    expect(pointHitsMarkRect(mark, 10, 10)).toBe(false);
    expect(markAtPoint(50, 45)?.value).toBe('evil.io');
    expect(markAtPoint(10, 10)).toBeNull();
  });

  it('accepts nested span / wrapping anchor as topmost', async () => {
    const { isMarkTopmostAtPoint } = await import('@/content/highlight/hit-test');
    const anchor = {} as Element;
    const span = { parentNode: anchor, parentElement: anchor } as unknown as Element;
    const textNode = {
      isConnected: true,
      parentElement: span,
      parentNode: span,
    } as unknown as Text;
    const mark = mockMark({ textNode, value: 'evil.io' });
    vi.stubGlobal('document', {
      elementsFromPoint: () => [anchor],
      elementFromPoint: () => anchor,
    });
    expect(isMarkTopmostAtPoint(mark, 10, 10)).toBe(true);
  });

  it('accepts text inside a shadow root, for which the document reports the host', async () => {
    const { isMarkTopmostAtPoint } = await import('@/content/highlight/hit-test');
    const host = {} as Element;
    const root = { parentNode: null, host } as unknown as ShadowRoot;
    const textNode = { isConnected: true, parentNode: root } as unknown as Text;
    vi.stubGlobal('document', { elementsFromPoint: () => [host] });
    expect(isMarkTopmostAtPoint(mockMark({ textNode }), 10, 10)).toBe(true);
  });

  it('rejects covering sibling overlays inside the text parent', async () => {
    const { markAtPoint, isMarkTopmostAtPoint } = await import('@/content/highlight/hit-test');
    const parent = {} as Element;
    const textNode = {
      isConnected: true,
      parentElement: parent,
      parentNode: parent,
    } as unknown as Text;
    const siblingOverlay = { parentNode: parent, parentElement: parent } as unknown as Element;
    const mark = mockMark({
      value: 'evil.io',
      textNode,
      range: {
        getClientRects: () => [mockRect(40, 40, 80, 14)],
      } as unknown as Range,
    });
    cs.iocMarks.push(mark);
    vi.stubGlobal('document', {
      elementsFromPoint: () => [siblingOverlay],
      elementFromPoint: () => siblingOverlay,
      caretPositionFromPoint: undefined,
      caretRangeFromPoint: undefined,
    });
    expect(isMarkTopmostAtPoint(mark, 50, 45)).toBe(false);
    expect(markAtPoint(50, 45)).toBeNull();
  });
});
