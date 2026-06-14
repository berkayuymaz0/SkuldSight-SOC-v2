// Options ayar formları — popup/side panel UI modu seçimi.

import { sendMessage } from '@/messaging/protocol';
import { storageSet } from '@/shared/storage-gateway';
import { STORAGE_KEYS } from '@/shared/core';

import { dom } from '../state';
import { showToast, t } from './shared';

/** Popup/side panel seçimine göre görsel karo durumunu günceller. */
function syncUiModeTiles(mode: 'popup' | 'sidepanel'): void {
  const isPanel = mode === 'sidepanel';
  const popupTile = dom.uiModePopup?.closest('.ui-mode-tile');
  const panelTile = dom.uiModeSidepanel?.closest('.ui-mode-tile');
  popupTile?.classList.toggle('is-selected', !isPanel);
  panelTile?.classList.toggle('is-selected', isPanel);
}
/** Kayıtlı UI modunu radyo düğmelerine ve karolara yansıtır. */
export function syncUiModeInputs(mode: 'popup' | 'sidepanel'): void {
  const isPanel = mode === 'sidepanel';
  if (dom.uiModePopup) {
    dom.uiModePopup.checked = !isPanel;
  }
  if (dom.uiModeSidepanel) {
    dom.uiModeSidepanel.checked = isPanel;
  }
  syncUiModeTiles(mode);
}
/** Formdan seçili UI modunu (popup veya sidepanel) okur. */
function readUiModeFromForm(): 'popup' | 'sidepanel' {
  if (dom.uiModeSidepanel?.checked) {
    return 'sidepanel';
  }
  return 'popup';
}
/** UI modunu storage'a kaydeder ve background'a uygular. */
async function saveUiMode(mode: 'popup' | 'sidepanel'): Promise<void> {
  const next = mode === 'sidepanel' ? 'sidepanel' : 'popup';
  await storageSet({ [STORAGE_KEYS.uiMode]: next });
  try {
    await sendMessage('APPLY_UI_MODE', { mode: next });
  } catch {
    await refreshUiModeFromBackground();
  }
  showToast(t('toastUiModeSaved'));
}
/** Background uyuyorsa kayıtlı UI modunu yeniden senkronize etmeyi dener. */
async function refreshUiModeFromBackground(): Promise<void> {
  try {
    await sendMessage('APPLY_UI_MODE', { mode: readUiModeFromForm() });
  } catch {
    // background may be asleep
  }
}
/** UI modu seçiminde değişikliği dinleyip kaydeder. */
export function bindUiModePicker(): void {
  [dom.uiModePopup, dom.uiModeSidepanel].forEach((input) => {
    if (!input) {
      return;
    }
    input.addEventListener('change', () => {
      if (!input.checked) {
        return;
      }
      const mode = readUiModeFromForm();
      syncUiModeInputs(mode);
      void saveUiMode(mode);
    });
  });
}
