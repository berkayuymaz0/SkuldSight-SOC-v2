// Options — the shared "Keyless sources" tab: one enable/pacing form per source.

import { KEYLESS_SOURCES } from '@/shared/integrations/keyless';
import { isFormDirty, resetFormDirtyStateIfClean, withFormSubmit } from '../../form-dirty';
import { saveIntegrationForm } from '../../settings/integration-form-save';

const formId = (id: string): string => `${id}-integration-form`;

export function bindKeylessOptions(afterWrite: () => void): void {
  for (const { id } of KEYLESS_SOURCES) {
    const form = document.querySelector<HTMLFormElement>(`#${formId(id)}`);
    form?.addEventListener('submit', (event) => {
      event.preventDefault();
      void withFormSubmit(formId(id), form.querySelector('button[type="submit"]'), () =>
        saveIntegrationForm(id, { afterWrite }),
      { successToastKey: 'toastSaved', errToastKey: 'toastErrSettingsSave', logTag: `${id}SettingsSave` });
    });
  }
}

export function areKeylessFormsClean(): boolean {
  return KEYLESS_SOURCES.every(({ id }) => !isFormDirty(formId(id)));
}

export function resetKeylessFormsIfClean(): void {
  for (const { id } of KEYLESS_SOURCES) resetFormDirtyStateIfClean(formId(id));
}
