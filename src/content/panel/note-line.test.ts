/** @vitest-environment happy-dom */
import { beforeEach, expect, it, vi } from 'vitest';

const send = vi.hoisted(() => vi.fn());
vi.mock('@/content/send-to-background', () => ({ sendToBackground: send }));
vi.mock('@/content/page-ioc', () => ({ ct: (key: string) => key }));

import { showPanelNote } from './note-line';

const target = { iocKind: 'domain', ioc: 'evil.com' };
const annotation = { kind: 'domain', value: 'evil.com', tags: ['fp', '<b>x</b>'], note: 'line\n<img src=x>', createdAt: 1, updatedAt: 1 };
let panel: HTMLElement;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  send.mockReset();
  panel = document.createElement('div');
  panel.innerHTML = '<div class="vt-panel-ioc-row"></div><div class="rest"></div>';
});

it('shows tags and text as text under the indicator and asks once per opening', async () => {
  send.mockResolvedValue({ ok: true, annotation });
  showPanelNote(panel, target, 101, () => true);
  await settle();
  showPanelNote(panel, target, 101, () => true);
  expect(send).toHaveBeenCalledOnce();
  expect(panel.querySelectorAll('.vt-panel-note')).toHaveLength(1);
  expect(panel.children[1]!.className).toBe('vt-panel-note');
  expect(panel.querySelector('img, b')).toBeNull();
  expect(panel.querySelector('.vt-panel-note')!.textContent).toBe('noteTag_fp<b>x</b>line\n<img src=x>');
});

it('adds nothing for a closed panel, a missing note, a refusal or a failure', async () => {
  send.mockResolvedValueOnce({ ok: true, annotation });
  showPanelNote(panel, target, 102, () => false);
  send.mockResolvedValueOnce({ ok: true, annotation: null });
  showPanelNote(panel, target, 103, () => true);
  await settle();
  send.mockResolvedValueOnce({ ok: false, error: 'unauthorized_message' });
  showPanelNote(panel, target, 104, () => true);
  await settle();
  send.mockRejectedValueOnce(new Error('gone'));
  showPanelNote(panel, target, 105, () => true);
  await settle();
  expect(panel.querySelector('.vt-panel-note')).toBeNull();
});
