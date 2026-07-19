// Options — kaydedilmemiş form değişiklikleri ve sticky kaydet çubuğu.

import { dom } from './state';
import { showConfirm } from './confirm-dialog';
import { t } from './settings';

const TRACKED_FORM_IDS = [
  'key-form',
  'abuse-key-form',
  'vt-integration-form',
  'abuse-integration-form',
  'usom-integration-form',
  'general-form',
  'vt-presets-form',
  'abuse-presets-form',
  'page-badges-form',
  'copy-summary-form',
  'news-sources-form',
] as const;

const snapshots = new Map<string, string>();
let dirtyForms = new Set<string>();
let barVisible = false;

/** UI-only kontrol (önizleme vb.) — kaydedilmez, dirty sayılmaz. */
function isDirtyIgnored(el: Element): boolean {
  return el.closest('[data-dirty-ignore]') != null;
}

function serializeForm(form: HTMLFormElement): string {
  const entries: string[] = [];
  const seen = new Set<string>();

  form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((el) => {
    if (isDirtyIgnored(el)) {
      return;
    }
    const key = el.name || el.id;
    if (!key || seen.has(key)) {
      return;
    }
    seen.add(key);
    entries.push(`${key}=${el.checked ? '1' : '0'}`);
  });

  form.querySelectorAll<HTMLInputElement>('input[type="radio"]:checked').forEach((el) => {
    if (isDirtyIgnored(el)) {
      return;
    }
    if (!el.name || seen.has(el.name)) {
      return;
    }
    seen.add(el.name);
    entries.push(`${el.name}=${el.value}`);
  });

  form
    .querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'input:not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]), select, textarea',
    )
    .forEach((el) => {
      if (isDirtyIgnored(el)) {
        return;
      }
      const key = el.name || el.id;
      if (!key || seen.has(key)) {
        return;
      }
      seen.add(key);
      entries.push(`${key}=${String(el.value)}`);
    });

  form
    .querySelectorAll<HTMLButtonElement>('button[aria-pressed]')
    .forEach((el) => {
      if (isDirtyIgnored(el)) {
        return;
      }
      const key = el.name || el.id || el.dataset.sectionId || '';
      if (!key || seen.has(key)) {
        return;
      }
      seen.add(key);
      entries.push(`${key}=${el.getAttribute('aria-pressed') === 'true' ? '1' : '0'}`);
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

function restoreAriaPressedButton(form: HTMLFormElement, key: string, value: string): boolean {
  const pressed = value === '1' ? 'true' : 'false';
  // Prefer data-section-id so dotted keys (e.g. vt.detections) are not treated as CSS ids.
  const btn =
    form.querySelector<HTMLButtonElement>(
      `button[aria-pressed][data-section-id="${CSS.escape(key)}"]`,
    ) ??
    form.querySelector<HTMLButtonElement>(`button[aria-pressed]#${CSS.escape(key)}`) ??
    form.querySelector<HTMLButtonElement>(`button[aria-pressed][name="${CSS.escape(key)}"]`);
  if (!btn) {
    return false;
  }
  btn.setAttribute('aria-pressed', pressed);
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
    const byName = form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      `input[name="${CSS.escape(key)}"], select[name="${CSS.escape(key)}"], textarea[name="${CSS.escape(key)}"]`,
    );
    if (byName.length > 0) {
      byName.forEach((el) => {
        if (el instanceof HTMLInputElement && el.type === 'checkbox') {
          el.checked = value === '1' || value === 'on';
        } else if (el instanceof HTMLInputElement && el.type === 'radio') {
          el.checked = el.value === value;
        } else {
          el.value = value;
        }
      });
      return;
    }
    const byId = form.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      `input#${CSS.escape(key)}, select#${CSS.escape(key)}, textarea#${CSS.escape(key)}`,
    );
    if (byId) {
      if (byId instanceof HTMLInputElement && byId.type === 'checkbox') {
        byId.checked = value === '1' || value === 'on';
      } else {
        byId.value = value;
      }
      return;
    }
    restoreAriaPressedButton(form, key, value);
  });
  if (id === 'news-sources-form') {
    form.dispatchEvent(new Event('news-sources-revert', { bubbles: true }));
  }
  if (id === 'page-badges-form') {
    form.dispatchEvent(new Event('page-ioc-lists-revert', { bubbles: true }));
  }
  if (id === 'copy-summary-form') {
    form.dispatchEvent(new Event('copy-summary-revert', { bubbles: true }));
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
