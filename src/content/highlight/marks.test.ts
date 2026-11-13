/** @vitest-environment happy-dom */
import { afterEach, describe, expect, it } from 'vitest';
import { cs, type IocMark } from '@/content/state';
import { moveMarksForValue } from './marks';

function mark(value: string, kind: IocMark['kind'] = 'url'): IocMark {
  const textNode = document.createTextNode(value);
  return { value, kind, textNode, start: 0, end: value.length, snapshot: value,
    range: document.createRange(), state: 'pending' };
}
afterEach(() => { cs.iocMarks.length = 0; });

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
