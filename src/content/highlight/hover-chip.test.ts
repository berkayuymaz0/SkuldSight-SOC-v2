/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { cs, type IocMark } from '@/content/state';

const at = vi.hoisted(() => ({ mark: null as unknown }));
vi.mock('./hit-test', () => ({ markAtPoint: () => at.mark }));
vi.mock('@/content/inline-scan', () => ({ showCachedOrScanPanel: vi.fn() }));
import { registerHoverChipListeners } from './hover-chip';

let frame = () => {};
const mark = (value: string) => ({
  kind: 'ip', value, state: 'pending', range: { getClientRects: () => [new DOMRect(250, 250, 80, 16)] },
}) as unknown as IocMark;

function hover(over: IocMark): void {
  at.mark = over;
  cs.iocMarks.splice(0, cs.iocMarks.length, over);
  const move = new MouseEvent('mousemove', { bubbles: true, clientX: 260, clientY: 258 });
  Object.defineProperty(move, 'isTrusted', { value: true });
  document.body.dispatchEvent(move);
  frame();
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => { frame = run; return 1; });
  cs.contentIocBadgesEnabled = true;
  cs.contentIocChip = 'hover';
  cs.domainPanel = document.createElement('div');
  cs.panelAnchorMark = mark('185.220.101.4');
  registerHoverChipListeners();
});
afterEach(() => {
  vi.unstubAllGlobals();
  cs.domainPanel = null;
  cs.panelAnchorMark = null;
  cs.iocMarks.length = 0;
});

it('offers other indicators while a panel is open, but not the one it shows', () => {
  hover(mark('45.10.1.3'));
  expect(cs.hoverChip?.hidden).toBe(false);
  hover(mark('185.220.101.4'));
  expect(cs.hoverChip?.hidden).toBe(true);
});
