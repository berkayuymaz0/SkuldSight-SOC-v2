// Options sayfası mount: form dinleyicileri ve storage senkronu.

import { refreshDynamicDomRefs } from './state';
import { bindUiModePicker } from './settings';
import { buildOptionsTemplates } from './templates';
import { bindAllOptionsListeners } from './mount-bindings';
import { loadInitialSettings } from './mount-load-settings';

/** Options sayfasının tam bootstrap'i: şablon, dinleyiciler ve ilk hydrate. */
export async function mountOptions(): Promise<void> {
  buildOptionsTemplates();
  refreshDynamicDomRefs();

  bindAllOptionsListeners();
  bindUiModePicker();

  try {
    await loadInitialSettings();
  } catch {
    // storage unavailable
  }
}
