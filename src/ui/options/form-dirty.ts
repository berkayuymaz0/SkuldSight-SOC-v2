// Options — kaydedilmemiş form değişiklikleri ve sticky kaydet çubuğu.

import { copySummaryDirtyFingerprint } from './settings/copy-summary';
import { SIEM_REVERT_EVENT, siemDraftFingerprint } from './siem/draft';
import { dom } from './state';
import { showConfirm } from './confirm-dialog';
import { setButtonBusy, showToast, t } from './settings';
import { chromeErrorMessage } from './settings/shared';

const DIRTY_SAVE_WAIT_MS = 15_000;
const DIRTY_SAVE_POLL_MS = 40;

const TRACKED_FORM_IDS = [
  'key-form',
  'abuse-key-form',
  'urlscan-key-form',
  'otx-key-form',
  'otx-integration-form',
  'vt-integration-form',
  'abuse-integration-form',
  'urlscan-integration-form',
  'abusech-key-form',
  'threatfox-integration-form',
  'urlhaus-integration-form',
  'malwarebazaar-integration-form',
  'usom-integration-form',
  'internetdb-integration-form',
  'hashlookup-integration-form',
  'dshield-integration-form',
  'layer3intel-integration-form',
  'spamhaus-integration-form',
  'general-form',
  'vt-presets-form',
  'abuse-presets-form',
  'page-badges-form',
  'copy-summary-form',
  'siem-form',
  'news-sources-form',
] as const;

/** Bubbles from a form after its saved values were put back. */
export const FORM_REVERTED_EVENT = 'options-form-reverted';

/** Forms whose controls show only part of the edited state: they compare and restore a draft. */
const DRAFT_FORMS: Partial<Record<string, { fingerprint: () => string; revertEvent: string }>> = {
  'copy-summary-form': { fingerprint: copySummaryDirtyFingerprint, revertEvent: 'copy-summary-revert' },
  'siem-form': { fingerprint: siemDraftFingerprint, revertEvent: SIEM_REVERT_EVENT },
};

const snapshots = new Map<string, string>();
let dirtyForms = new Set<string>();
let barVisible = false;

/** UI-only kontrol (önizleme vb.) — kaydedilmez, dirty sayılmaz. */
function isDirtyIgnored(el: Element): boolean {
  return el.closest('[data-dirty-ignore]') != null;
}

function serializeForm(form: HTMLFormElement): string {
  const draft = DRAFT_FORMS[form.id];
  if (draft) {
    return draft.fingerprint();
  }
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
      // Values may hold the "|" that separates entries (a URL rule, for example).
      entries.push(`${key}=${encodeURIComponent(el.value)}`);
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

/** Şu an dirty olan tüm formları döndürür (birden fazla sekme aynı anda dirty olabilir). */
function dirtyFormElements(): HTMLFormElement[] {
  const out: HTMLFormElement[] = [];
  for (const id of dirtyForms) {
    const form = document.getElementById(id) as HTMLFormElement | null;
    if (form) {
      out.push(form);
    }
  }
  return out;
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

let unsavedSaveInFlight = false;

/** Forms that finished submit with failure — sticky save should unlock immediately. */
const failedSaveForms = new Set<string>();
/** Forms whose save finished, even if newer edits made them dirty again. */
const savedForms = new Set<string>();

/** Form başarıyla kaydedildikten sonra dirty bayrağını temizler. */
export function resetFormDirtyState(formId: string): void {
  failedSaveForms.delete(formId);
  clearDirty(formId);
}

/** After the first load: the values now on screen are the saved ones, for every form. */
export function resetAllFormDirtyStates(): void {
  TRACKED_FORM_IDS.forEach((id) => resetFormDirtyState(id));
}

/** True when the form has unsaved local edits. */
export function isFormDirty(formId: string): boolean {
  return dirtyForms.has(formId);
}

/** Remote storage sync: only clear dirty when the user is not mid-edit. */
export function resetFormDirtyStateIfClean(formId: string): void {
  if (isFormDirty(formId)) {
    return;
  }
  resetFormDirtyState(formId);
}

/** Form kaydı başarısız olduğunda sticky Save poll'unu hemen serbest bırakır. */
export function notifyFormSaveFailed(formId: string): void {
  if (!formId) {
    return;
  }
  failedSaveForms.add(formId);
}

/** Busy + dirty reset + fail toast — options form submit/reset ortak gövdesi. */
export function withFormSubmit(
  formId: string,
  btn: HTMLButtonElement | null | undefined,
  work: () => Promise<void>,
  opts: { errToastKey: string; logTag: string; successToastKey?: string },
): void {
  setButtonBusy(btn ?? null, true);
  const form = document.getElementById(formId) as HTMLFormElement | null;
  const submitted = form ? serializeForm(form) : '';
  let editedMeanwhile = false;
  const onEdit = (): void => {
    editedMeanwhile = true;
  };
  form?.addEventListener('input', onEdit);
  form?.addEventListener('change', onEdit);
  void work()
    .then(() => {
      if (opts.successToastKey) {
        showToast(t(opts.successToastKey));
      }
      resetFormDirtyState(formId);
      if (form && editedMeanwhile) {
        // Typed while the save was running: what was sent is saved, the rest is not.
        snapshots.set(formId, submitted);
        if (serializeForm(form) !== submitted) {
          markDirty(formId);
        }
      }
      savedForms.add(formId);
    })
    .catch((err) => {
      console.error(`[SkuldSight:options:${opts.logTag}]`, err);
      notifyFormSaveFailed(formId);
      showToast(chromeErrorMessage(t(opts.errToastKey)), 'error');
    })
    .finally(() => {
      form?.removeEventListener('input', onEdit);
      form?.removeEventListener('change', onEdit);
      setButtonBusy(btn ?? null, false);
    });
}

/** Sticky kaydet çubuğu dinleyicilerini kaydeder. */
export function bindUnsavedBar(): void {
  dom.unsavedSave?.addEventListener('click', () => {
    if (unsavedSaveInFlight) {
      return;
    }
    // Serialize dirty-form submits so shared INTEGRATION_* storage writes cannot race.
    unsavedSaveInFlight = true;
    const saveBtn = dom.unsavedSave;
    setButtonBusy(saveBtn, true);
    void (async () => {
      try {
        const forms = dirtyFormElements();
        for (const form of forms) {
          const id = form.id;
          failedSaveForms.delete(id);
          savedForms.delete(id);
          form.requestSubmit();
          const deadline = Date.now() + DIRTY_SAVE_WAIT_MS;
          while (
            dirtyForms.has(id) &&
            !failedSaveForms.has(id) &&
            !savedForms.has(id) &&
            Date.now() < deadline
          ) {
            await new Promise((r) => setTimeout(r, DIRTY_SAVE_POLL_MS));
          }
          if (failedSaveForms.has(id)) {
            failedSaveForms.delete(id);
            console.warn('[SkuldSight:options:unsavedSave]', 'save failed for', id);
            showToast(t('optUnsavedSaveFailed'), 'error');
            break;
          }
          if (dirtyForms.has(id) && !savedForms.has(id)) {
            console.warn('[SkuldSight:options:unsavedSave]', 'timeout waiting for', id);
            showToast(t('optUnsavedSaveTimeout'), 'error');
            break;
          }
        }
      } catch (err) {
        console.error('[SkuldSight:options:unsavedSave]', err);
      } finally {
        unsavedSaveInFlight = false;
        setButtonBusy(saveBtn, false);
      }
    })();
  });
  dom.unsavedRevert?.addEventListener('click', () => {
    dirtyFormElements().forEach((form) => restoreFormFromSnapshot(form));
  });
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
  // Draft forms: a native reset would rewind their view selects to the HTML default, and
  // the fingerprint is JSON. Their revert event restores the draft.
  const draft = DRAFT_FORMS[id];
  if (!draft) {
    form.reset();
  }
  const pairs = draft ? [] : snap.split('|');
  pairs.forEach((pair) => {
    const eq = pair.indexOf('=');
    if (eq < 0) {
      return;
    }
    const key = pair.slice(0, eq);
    const value = decodeURIComponent(pair.slice(eq + 1));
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
  if (draft) {
    form.dispatchEvent(new Event(draft.revertEvent, { bubbles: true }));
  }
  // Values were set without events: dependent labels, matrices and disabled states follow.
  form.dispatchEvent(new Event(FORM_REVERTED_EVENT, { bubbles: true }));
  clearDirty(id);
}
