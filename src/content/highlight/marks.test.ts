/** @vitest-environment happy-dom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cs, type IocMark } from '@/content/state';
import {
  MARK_AT_POINT_DENSE_THRESHOLD,
  MARK_AT_POINT_MAX_GEOMETRY,
  markAtPoint,
} from './hit-test';
import { moveMarksForValue } from './marks';

function mark(value: string, kind: IocMark['kind'] = 'url'): IocMark {
  const textNode = document.createTextNode(value);
  return { value, kind, textNode, start: 0, end: value.length, snapshot: value,
    range: document.createRange(), state: 'pending' };
}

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

afterEach(() => {
  cs.iocMarks.length = 0;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('on-page verdict isolation', () => {
  it('keeps case-sensitive URL paths and query tokens independent', () => {
    const clean = mark('https://example.com/Login?token=Ab');
    const otherPath = mark('https://example.com/login?token=Ab');
    const otherQuery = mark('https://example.com/Login?token=ab');
    const duplicate = mark(clean.value);
    cs.iocMarks.push(clean, otherPath, otherQuery, duplicate);
    moveMarksForValue('url', clean.value, 'clean');
    moveMarksForValue('url', otherPath.value, 'malicious');
    expect(cs.iocMarks.map(m => m.state)).toEqual(['clean', 'malicious', 'pending', 'clean']);
  });
  it('still updates equivalent case-insensitive domains together', () => {
    cs.iocMarks.push(mark('Example.com', 'domain'), mark('example.com', 'domain'));
    moveMarksForValue('domain', 'example.com', 'clean');
    expect(cs.iocMarks.every(m => m.state === 'clean')).toBe(true);
  });
});

describe('markAtPoint dense cap', () => {
  it('keeps a far-center in-box hover mark among many nearer PAD-only candidates', () => {
    const parent = {} as Element;
    const textNode = {
      isConnected: true,
      parentElement: parent,
      parentNode: parent,
    } as unknown as Text;
    const px = 200;
    const py = 200;

    // Dense set: many PAD-only neighbors with close centers, plus one large
    // in-box mark whose center is far (loses under pure center-distance top-32).
    const target = mark('hover.ioc', 'domain');
    target.textNode = textNode;
    target.range = {
      getBoundingClientRect: () => mockRect(0, 0, 2000, 400),
      getClientRects: () => [mockRect(px - 5, py - 5, 10, 10)],
    } as unknown as Range;

    for (let i = 0; i < MARK_AT_POINT_DENSE_THRESHOLD; i++) {
      const near = mark(`near-${i}.ioc`, 'domain');
      near.textNode = textNode;
      const left = px + 2 + (i % 3);
      const top = py - 1 + (i % 2);
      near.range = {
        getBoundingClientRect: () => mockRect(left, top, 4, 4),
        getClientRects: () => [mockRect(left, top, 4, 4)],
      } as unknown as Range;
      cs.iocMarks.push(near);
    }
    cs.iocMarks.push(target);

    expect(cs.iocMarks.length).toBeGreaterThan(MARK_AT_POINT_DENSE_THRESHOLD);
    expect(cs.iocMarks.length).toBeGreaterThan(MARK_AT_POINT_MAX_GEOMETRY);

    vi.stubGlobal('document', {
      elementFromPoint: () => parent,
      elementsFromPoint: () => [parent],
      caretPositionFromPoint: undefined,
      caretRangeFromPoint: undefined,
    });

    expect(markAtPoint(px, py)?.value).toBe('hover.ioc');
  });
});
