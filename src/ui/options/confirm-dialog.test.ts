/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('./settings', () => ({ t: (key: string) => key }));
import { bindConfirmDialog, showConfirm } from './confirm-dialog';

let dialog: HTMLDialogElement;
beforeEach(() => {
  document.body.innerHTML = '<button id="opener">Clear</button><dialog id="options-confirm-dialog"><h2 id="options-confirm-title"></h2><p id="options-confirm-body"></p><button id="options-confirm-ok">OK</button><button id="options-confirm-cancel">Cancel</button></dialog>';
  dialog = document.querySelector('dialog')!;
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; dialog.dispatchEvent(new Event('close')); };
  vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({ left: 100, right: 400, top: 100, bottom: 300 } as DOMRect);
  document.getElementById('opener')!.focus();
  bindConfirmDialog();
});
describe('confirmation interaction', () => {
  it('keeps the dialog open when its interior padding is clicked', async () => {
    const result = showConfirm({ title: 'Clear', body: 'Confirm?', danger: true });
    dialog.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 120, clientY: 120 }));
    expect(dialog.open).toBe(true);
    expect(document.activeElement?.id).toBe('options-confirm-cancel');
    document.getElementById('options-confirm-ok')!.click();
    expect(await result).toBe(true);
    expect(document.activeElement?.id).toBe('opener');
  });
  it('cancels when the actual backdrop is clicked', async () => {
    const result = showConfirm({ title: 'Clear', body: 'Confirm?' });
    dialog.dispatchEvent(new MouseEvent('click', { clientX: 10, clientY: 10 }));
    expect(await result).toBe(false);
    expect(document.activeElement?.id).toBe('opener');
  });
  it('settles a native close as cancellation', async () => {
    const result = showConfirm({ title: 'Clear', body: 'Confirm?' });
    dialog.close();
    expect(await result).toBe(false);
  });
});
