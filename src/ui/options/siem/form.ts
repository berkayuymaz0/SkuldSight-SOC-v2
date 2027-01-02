// Options "SIEM sorguları" sekmesi: şablon düzenleme ve canlı önizleme.

import {
  DEFAULT_SIEM_TEMPLATES,
  isSiemKind,
  isSiemPlatform,
  MAX_SIEM_DAYS,
  needsFieldCheck,
  normalizeSiemDays,
  renderSiemQuery,
  SIEM_PLATFORM_LABELS,
  SIEM_PLATFORMS,
  SIEM_QUOTES,
  siemTemplateProblem,
  unknownSiemPlaceholder,
  type SiemKind,
  type SiemPlatform,
} from '@/shared/siem';
import { iocKindLabel } from '@/shared/ioc';
import { storageGet, storageSet } from '@/shared/storage-gateway';
import { STORAGE_KEYS } from '@/shared/storage-keys';

import {
  isFormDirty,
  notifyFormSaveFailed,
  resetFormDirtyState,
  withFormSubmit,
} from '../form-dirty';
import { showToast, t } from '../settings';
import {
  editSiemDays,
  editSiemDraft,
  firstSiemDraftProblem,
  isSiemDraftChanged,
  markSiemTemplatesSaved,
  readSiemDays,
  readSiemDraft,
  revertSiemDraft,
  setSavedSiemDays,
  setSavedSiemTemplates,
  SIEM_REVERT_EVENT,
  siemDraftPayload,
  type SiemDraftProblem,
} from './draft';

const FORM_ID = 'siem-form';

const SAMPLE_IOC: Record<SiemKind, string> = {
  ip: '203.0.113.10',
  domain: 'malicious.example',
  url: 'https://malicious.example/login?id=1',
  file: '44d88612fea8a8f36de82e1278abb02f',
};
/** The preview must not change on every keystroke. */
const SAMPLE_UUID = '00000000-0000-4000-8000-000000000000';

const PROBLEM_KEYS = {
  'missing-ioc': 'optSiemErrMissing',
  unquoted: 'optSiemErrUnquoted',
  'too-long': 'optSiemErrTooLong',
  'unknown-placeholder': 'optSiemErrPlaceholder',
} as const;

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
const platformEl = () => byId<HTMLSelectElement>('siem-platform');
const kindEl = () => byId<HTMLSelectElement>('siem-kind');
const daysEl = () => byId<HTMLInputElement>('siem-days');
const templateEl = () => byId<HTMLTextAreaElement>('siem-template');

function selection(): { platform: SiemPlatform; kind: SiemKind } {
  const platform = platformEl()?.value;
  const kind = kindEl()?.value;
  return {
    platform: isSiemPlatform(platform) ? platform : 'kql',
    kind: isSiemKind(kind) ? kind : 'ip',
  };
}

function problemText({ platform, kind, problem }: SiemDraftProblem): string {
  return t(PROBLEM_KEYS[problem], {
    platform: SIEM_PLATFORM_LABELS[platform],
    kind: iocKindLabel(kind, t),
    quotes: SIEM_QUOTES[platform].map((quote) => `${quote}…${quote}`).join(t('optSiemOr')),
    name: unknownSiemPlaceholder(readSiemDraft(platform, kind)),
  });
}

/** Preview, error and notes for the template on screen. */
function paintAround(): void {
  const { platform, kind } = selection();
  const template = readSiemDraft(platform, kind);
  const problem = siemTemplateProblem(platform, kind, template);
  const error = byId('siem-error');
  if (error) {
    error.hidden = !problem;
    error.textContent = problem ? problemText({ platform, kind, problem }) : '';
  }
  templateEl()?.setAttribute('aria-invalid', String(!!problem));
  const changed = isSiemDraftChanged(platform, kind);
  const badge = byId('siem-changed');
  if (badge) {
    badge.hidden = !changed;
  }
  const reset = byId<HTMLButtonElement>('btn-siem-reset');
  if (reset) {
    reset.disabled = !changed;
  }
  const note = byId('siem-options-field-note');
  if (note) {
    note.hidden = !needsFieldCheck(platform, kind);
  }
  const preview = byId('siem-preview');
  if (preview) {
    preview.textContent = renderSiemQuery({
      platform,
      kind,
      template,
      ioc: SAMPLE_IOC[kind],
      uuid: SAMPLE_UUID,
      days: readSiemDays(),
    });
  }
}

function paint(): void {
  const area = templateEl();
  if (area) {
    const { platform, kind } = selection();
    area.value = readSiemDraft(platform, kind);
  }
  const days = daysEl();
  if (days) {
    days.value = String(readSiemDays());
  }
  paintAround();
}

function showProblem(found: SiemDraftProblem): void {
  const platform = platformEl();
  const kind = kindEl();
  if (platform && kind) {
    platform.value = found.platform;
    kind.value = found.kind;
  }
  paint();
  templateEl()?.focus();
  showToast(problemText(found), 'error');
}

export async function loadSiemForm(): Promise<void> {
  const data = await storageGet([STORAGE_KEYS.siemTemplates, STORAGE_KEYS.siemDays]);
  setSavedSiemDays(data[STORAGE_KEYS.siemDays]);
  setSavedSiemTemplates(data[STORAGE_KEYS.siemTemplates]);
  paint();
  resetFormDirtyState(FORM_ID);
}

export function bindSiemForm(): void {
  const form = byId<HTMLFormElement>(FORM_ID);
  const platform = platformEl();
  if (!form || !platform) {
    return;
  }
  platform.replaceChildren(
    ...SIEM_PLATFORMS.map((id) => {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = SIEM_PLATFORM_LABELS[id];
      return option;
    }),
  );
  // Before the form's own listener compares the draft: the textarea hears the event first.
  templateEl()?.addEventListener('input', (e) => {
    const { platform: id, kind } = selection();
    editSiemDraft(id, kind, (e.currentTarget as HTMLTextAreaElement).value);
    paintAround();
  });
  daysEl()?.addEventListener('input', (e) => {
    const value = Number((e.currentTarget as HTMLInputElement).value);
    editSiemDays(value);
    paintAround();
  });
  platform.addEventListener('change', paint);
  kindEl()?.addEventListener('change', paint);
  byId('btn-siem-reset')?.addEventListener('click', () => {
    const { platform: id, kind } = selection();
    editSiemDraft(id, kind, DEFAULT_SIEM_TEMPLATES[id][kind]);
    paint();
    form.dispatchEvent(new Event('change'));
    templateEl()?.focus();
  });
  form.addEventListener(SIEM_REVERT_EVENT, () => {
    revertSiemDraft();
    paint();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const problem = firstSiemDraftProblem();
    if (problem) {
      showProblem(problem);
      notifyFormSaveFailed(FORM_ID);
      return;
    }
    const days = readSiemDays();
    if (normalizeSiemDays(days) !== days) {
      daysEl()?.focus();
      showToast(t('optSiemErrDays', { max: MAX_SIEM_DAYS }), 'error');
      notifyFormSaveFailed(FORM_ID);
      return;
    }
    const payload = siemDraftPayload();
    withFormSubmit(
      FORM_ID,
      form.querySelector<HTMLButtonElement>('button[type="submit"]'),
      async () => {
        await storageSet({ [STORAGE_KEYS.siemTemplates]: payload, [STORAGE_KEYS.siemDays]: days });
        markSiemTemplatesSaved(payload, days);
      },
      { successToastKey: 'toastSiemSaved', errToastKey: 'toastErrSiemSave', logTag: 'siemSave' },
    );
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') {
      return;
    }
    const { [STORAGE_KEYS.siemTemplates]: templates, [STORAGE_KEYS.siemDays]: days } = changes;
    if ((templates || days) && !isFormDirty(FORM_ID)) {
      if (templates) setSavedSiemTemplates(templates.newValue);
      if (days) setSavedSiemDays(days.newValue);
      paint();
      resetFormDirtyState(FORM_ID);
    }
    if (changes.vtUiLang) {
      // After the page's own listener has switched the language.
      setTimeout(paintAround, 0);
    }
  });
}
