// Options — özel onay diyalogu.

import { t } from './settings';

export interface ConfirmOptions {
  title: string;
  body: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

let resolvePending: ((value: boolean) => void) | null = null;

function dialogEl(): HTMLDialogElement | null {
  return document.getElementById('options-confirm-dialog') as HTMLDialogElement | null;
}

/** Onay diyalogunu gösterir; kullanıcı seçimini Promise olarak döndürür. */
export function showConfirm(opts: ConfirmOptions): Promise<boolean> {
  const dlg = dialogEl();
  if (!dlg) {
    return Promise.resolve(window.confirm(`${opts.title}\n\n${opts.body}`));
  }

  const title = dlg.querySelector('#options-confirm-title');
  const body = dlg.querySelector('#options-confirm-body');
  const btnConfirm = dlg.querySelector('#options-confirm-ok') as HTMLButtonElement | null;
  const btnCancel = dlg.querySelector('#options-confirm-cancel') as HTMLButtonElement | null;

  dlg.setAttribute('aria-labelledby', 'options-confirm-title');
  dlg.setAttribute('aria-describedby', 'options-confirm-body');

  if (title) {
    title.textContent = opts.title;
  }
  if (body) {
    body.textContent = opts.body;
  }
  if (btnConfirm) {
    btnConfirm.textContent = opts.confirmLabel ?? t('optConfirmOk');
    btnConfirm.classList.toggle('btn-danger', opts.danger === true);
    btnConfirm.classList.toggle('btn-primary', opts.danger !== true);
  }
  if (btnCancel) {
    btnCancel.textContent = opts.cancelLabel ?? t('optConfirmCancel');
  }

  if (resolvePending) {
    resolvePending(false);
    resolvePending = null;
  }

  return new Promise<boolean>((resolve) => {
    resolvePending = resolve;
    if (typeof dlg.showModal === 'function') {
      dlg.showModal();
    } else {
      dlg.hidden = false;
    }
    // Prefer Cancel for destructive confirms; otherwise Confirm.
    const focusTarget = opts.danger ? btnCancel : btnConfirm;
    focusTarget?.focus();
  });
}

function closeDialog(result: boolean): void {
  const dlg = dialogEl();
  if (dlg) {
    if (typeof dlg.close === 'function') {
      dlg.close();
    } else {
      dlg.hidden = true;
    }
  }
  if (resolvePending) {
    resolvePending(result);
    resolvePending = null;
  }
}

/** Diyalog buton dinleyicilerini kaydeder. */
export function bindConfirmDialog(): void {
  const dlg = dialogEl();
  if (!dlg) {
    return;
  }

  dlg.querySelector('#options-confirm-ok')?.addEventListener('click', () => closeDialog(true));
  dlg.querySelector('#options-confirm-cancel')?.addEventListener('click', () => closeDialog(false));
  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeDialog(false);
  });
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) {
      closeDialog(false);
    }
  });
}
