// Options — kaydedilmemiş form değişiklikleri ve sticky kaydet çubuğu.

import { dom } from './state';
import { showConfirm } from './confirm-dialog';
import { t } from './settings';

const TRACKED_FORM_IDS = [
  'key-form',
  'abuse-key-form',
  'vt-integration-form',
  'abuse-integration-form',
  'general-form',
  'vt-presets-form',
  'abuse-presets-form',
  'page-badges-form',
  'heimdall-form',
  'copy-summary-form',
  'news-sources-form',
] as const;

const snapshots = new Map<string, string>();
let dirtyForms = new Set<string>();
let barVisible = false;

function serializeForm(form: HTMLFormElement): string {
  const fd = new FormData(form);
  const entries: string[] = [];
  fd.forEach((value, key) => {
    entries.push(`${key}=${String(value)}`);
  });
  form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((el) => {
    if (!el.name && el.id) {
      entries.push(`${el.id}=${el.checked ? '1' : '0'}`);
    }
  });
  form.querySelectorAll<HTMLInputElement>('input:not([name])').forEach((el) => {
    if (el.id) {
      entries.push(`${el.id}=${el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value}`);
    }
  });
  return entries.sort().join('|');
}

function activeDirtyForm(): HTMLFormElement | null {
  for (const id of dirtyForms) {
    const form = document.getElementById(id) as HTMLFormElement | null;
    if (form) {
      return form;
    }
  }
  return null;
}

function updateStickyBar(): void {
  const bar = dom.unsavedBar;
  if (!bar) {
    return;
  }
  const hasDirty = dirtyForms.size > 0;
  if (hasDirty === barVisible) {
    return;
  }
  barVisible = hasDirty;
  bar.hidden = !hasDirty;
}

function markDirty(formId: string): void {
  dirtyForms.add(formId);
  updateStickyBar();
}

function clearDirty(formId: string): void {
  dirtyForms.delete(formId);
  const form = document.getElementById(formId) as HTMLFormElement | null;
  if (form) {
    snapshots.set(formId, serializeForm(form));
  }
  updateStickyBar();
}

/** Tüm izlenen formların başlangıç snapshot'ını alır. */
export function initFormDirtyTracking(): void {
  TRACKED_FORM_IDS.forEach((id) => {
    const form = document.getElementById(id) as HTMLFormElement | null;
    if (!form) {
      return;
    }
    snapshots.set(id, serializeForm(form));
    form.addEventListener('input', () => {
      const snap = snapshots.get(id) ?? '';
      if (serializeForm(form) !== snap) {
        markDirty(id);
      } else {
        clearDirty(id);
      }
    });
    form.addEventListener('change', () => {
      const snap = snapshots.get(id) ?? '';
      if (serializeForm(form) !== snap) {
        markDirty(id);
      } else {
        clearDirty(id);
      }
    });
    form.addEventListener('submit', () => {
      window.setTimeout(() => clearDirty(id), 0);
    });
  });

  window.addEventListener('beforeunload', (e) => {
    if (dirtyForms.size === 0) {
      return;
    }
    e.preventDefault();
    e.returnValue = '';
  });
}

/** Form başarıyla kaydedildikten sonra dirty bayrağını temizler. */
export function resetFormDirtyState(formId: string): void {
  clearDirty(formId);
}

export function hasUnsavedChanges(): boolean {
  return dirtyForms.size > 0;
}

/** Sekme değişiminden önce kaydedilmemiş değişiklikleri sorar. */
export async function confirmDiscardUnsavedChanges(): Promise<boolean> {
  if (dirtyForms.size === 0) {
    return true;
  }
  const ok = await showConfirm({
    title: t('optUnsavedTitle'),
    body: t('optUnsavedBody'),
    confirmLabel: t('optUnsavedDiscard'),
    cancelLabel: t('optConfirmCancel'),
    danger: true,
  });
  if (!ok) {
    return false;
  }
  for (const id of [...dirtyForms]) {
    const form = document.getElementById(id) as HTMLFormElement | null;
    if (form) {
      restoreFormFromSnapshot(form);
    }
  }
  return true;
}

function restoreFormFromSnapshot(form: HTMLFormElement): void {
  const id = form.id;
  const snap = snapshots.get(id);
  if (!snap) {
    return;
  }
  form.reset();
  snap.split('|').forEach((pair) => {
    const eq = pair.indexOf('=');
    if (eq < 0) {
      return;
    }
    const key = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    const byName = form.querySelector<HTMLInputElement>(`[name="${key}"]`);
    const byId = form.querySelector<HTMLInputElement>(`#${CSS.escape(key)}`);
    const el = byName ?? byId;
    if (!el) {
      return;
    }
    if (el.type === 'checkbox') {
      el.checked = value === '1' || value === 'on';
    } else {
      el.value = value;
    }
  });
  if (id === 'news-sources-form') {
    form.dispatchEvent(new Event('news-sources-revert', { bubbles: true }));
  }
  clearDirty(id);
}

/** Sticky kaydet çubuğu dinleyicilerini kaydeder. */
export function bindUnsavedBar(): void {
  dom.unsavedSave?.addEventListener('click', () => {
    const form = activeDirtyForm();
    form?.requestSubmit();
  });
  dom.unsavedRevert?.addEventListener('click', () => {
    const form = activeDirtyForm();
    if (form) {
      restoreFormFromSnapshot(form);
    }
  });
}
