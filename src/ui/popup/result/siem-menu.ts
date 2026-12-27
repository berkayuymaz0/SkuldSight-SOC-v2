// Sonuç kartındaki SIEM düğmesi: son seçilen platformun sorgusunu kopyalar; ok, listeyi açar.

import { t } from '@/i18n';
import {
  isSiemKind,
  isSiemPlatform,
  needsFieldCheck,
  normalizeSiemDays,
  normalizeSiemOverrides,
  renderSiemQuery,
  SIEM_PLATFORM_LABELS,
  SIEM_PLATFORMS,
  siemTemplateFor,
  type SiemPlatform,
  type SiemTemplateOverrides,
} from '@/shared/siem';
import { storageGet, storageSet } from '@/shared/storage-gateway';
import { STORAGE_KEYS } from '@/shared/storage-keys';
import { copyToClipboard, openOptions, showCopyToast } from '@/ui/popup/helpers';
import { logPopupError } from '@/ui/popup/helpers/safe-log';
import { popupState } from '@/ui/popup/state';

const copyEl = () => document.getElementById('btn-siem-query') as HTMLButtonElement | null;
const arrowEl = () => document.getElementById('btn-siem-menu') as HTMLButtonElement | null;
const menuEl = () => document.getElementById('siem-menu');

/** Closes the menu; false when it was not open. */
export function closeSiemMenu(): boolean {
  const menu = menuEl();
  if (!menu || menu.hidden) {
    return false;
  }
  const hadFocus = menu.contains(document.activeElement);
  menu.hidden = true;
  arrowEl()?.setAttribute('aria-expanded', 'false');
  if (hadFocus) {
    arrowEl()?.focus();
  }
  return true;
}

let shownIoc = '';
/** The platform copied last; the button copies it again without opening the list. */
let lastPlatform: SiemPlatform | null = null;

/** Names the platform on the button. Also called after a language change. */
export function paintSiemTrigger(): void {
  const button = copyEl();
  const label = document.getElementById('siem-query-label');
  if (!button || !label) {
    return;
  }
  label.textContent = lastPlatform ? SIEM_PLATFORM_LABELS[lastPlatform] : t('siemQuery');
  if (!lastPlatform) {
    button.removeAttribute('title');
    button.removeAttribute('aria-label');
    return;
  }
  const text = t('siemCopyAgain', { platform: SIEM_PLATFORM_LABELS[lastPlatform] });
  const kind = popupState.lastResultPayload?.iocKind;
  button.setAttribute('aria-label', text);
  button.title =
    isSiemKind(kind) && needsFieldCheck(lastPlatform, kind) ? `${text}. ${t('siemFieldNote')}` : text;
}

function setLastPlatform(value: unknown): void {
  lastPlatform = isSiemPlatform(value) ? value : null;
  paintSiemTrigger();
}

/** Called on every render of the card; the menu closes only when the indicator changes. */
export function syncSiemMenu(payload: { ioc?: string; iocKind?: string }): void {
  const next = `${payload.iocKind}:${payload.ioc}`;
  if (next !== shownIoc) {
    shownIoc = next;
    closeSiemMenu();
  }
  const action = document.getElementById('siem-action');
  if (action) {
    action.hidden = !payload.ioc || !isSiemKind(payload.iocKind);
  }
  paintSiemTrigger();
}

async function copyQuery(platform: SiemPlatform, { overrides, days }: SiemSettings): Promise<void> {
  const payload = popupState.lastResultPayload;
  const kind = payload?.iocKind;
  if (!payload?.ioc || !isSiemKind(kind)) {
    return;
  }
  try {
    await copyToClipboard(
      renderSiemQuery({
        platform,
        kind,
        ioc: payload.ioc,
        template: siemTemplateFor(overrides, platform, kind),
        days,
      }),
    );
  } catch (err) {
    logPopupError('popup:siemCopy', err);
    showCopyToast(t('siemCopyFailed'));
    return;
  }
  showCopyToast(t('siemCopied', { platform: SIEM_PLATFORM_LABELS[platform] }));
  closeSiemMenu();
  rememberSiemPlatform(platform);
}

export function lastSiemPlatform(): SiemPlatform | null {
  return lastPlatform;
}

export function rememberSiemPlatform(platform: SiemPlatform): void {
  if (platform === lastPlatform) {
    return;
  }
  setLastPlatform(platform);
  void storageSet({ [STORAGE_KEYS.siemPlatform]: platform }).catch((err) =>
    logPopupError('popup:siemPlatformSave', err),
  );
}

export interface SiemSettings {
  overrides: SiemTemplateOverrides;
  days: number;
}

export async function readSiemSettings(): Promise<SiemSettings> {
  const data = await storageGet([STORAGE_KEYS.siemTemplates, STORAGE_KEYS.siemDays]).catch((err): Record<string, unknown> => {
    logPopupError('popup:siemTemplates', err);
    return {};
  });
  return {
    overrides: normalizeSiemOverrides(data[STORAGE_KEYS.siemTemplates]),
    days: normalizeSiemDays(data[STORAGE_KEYS.siemDays]),
  };
}

async function openSiemMenu(): Promise<void> {
  const menu = menuEl();
  const list = document.getElementById('siem-platforms');
  const kind = popupState.lastResultPayload?.iocKind;
  if (!menu || !list || !isSiemKind(kind)) {
    return;
  }
  const settings = await readSiemSettings();
  list.replaceChildren(
    ...SIEM_PLATFORMS.map((platform) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'siem-platform';
      button.textContent = SIEM_PLATFORM_LABELS[platform];
      button.setAttribute('aria-pressed', String(platform === lastPlatform));
      button.addEventListener('click', () => void copyQuery(platform, settings));
      return button;
    }),
  );
  const note = document.getElementById('siem-field-note');
  if (note) {
    note.hidden = !needsFieldCheck('aql', kind);
  }
  menu.hidden = false;
  arrowEl()?.setAttribute('aria-expanded', 'true');
  (list.querySelector<HTMLElement>('[aria-pressed="true"]') ?? list.querySelector('button'))?.focus();
}

function toggleSiemMenu(): void {
  if (!closeSiemMenu()) {
    void openSiemMenu();
  }
}

export function wireSiemMenu(): void {
  copyEl()?.addEventListener('click', () => {
    const platform = lastPlatform;
    if (platform) void readSiemSettings().then((settings) => copyQuery(platform, settings));
    else toggleSiemMenu();
  });
  arrowEl()?.addEventListener('click', toggleSiemMenu);
  document.getElementById('btn-siem-templates')?.addEventListener('click', () => openOptions('siem'));
  document.getElementById('siem-action')?.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowUp' && menuEl()?.hidden) {
      event.preventDefault();
      void openSiemMenu();
    }
  });
  // The side panel and the popup share the choice.
  chrome.storage.onChanged.addListener((changes, area) => {
    const change = changes[STORAGE_KEYS.siemPlatform];
    if (area === 'local' && change) setLastPlatform(change.newValue);
  });
  void storageGet([STORAGE_KEYS.siemPlatform])
    .then((data) => setLastPlatform(data[STORAGE_KEYS.siemPlatform]))
    .catch((err) => logPopupError('popup:siemPlatform', err));
}
