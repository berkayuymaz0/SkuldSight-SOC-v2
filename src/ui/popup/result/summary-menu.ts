// "Özeti kopyala" düğmesi: son kullanılan profili kopyalar; ok, Triage/Rapor listesini açar.

import { t } from '@/i18n';
import type { CopySummaryProfileId } from '@/shared/summary';
import { resolveCopySummaryConfigFromStorage } from '@/shared/summary/config';
import { storageGet, storageSet } from '@/shared/storage-gateway';
import { copyToClipboard, showCopyToast } from '@/ui/popup/helpers';
import { logPopupError } from '@/ui/popup/helpers/safe-log';
import { COPY_SUMMARY_CONFIG_KEY, COPY_SUMMARY_FIELDS_KEY, popupState } from '@/ui/popup/state';

import { buildPopupCopySummary } from './copy-summary-ui';
import { closeSiemMenu } from './siem-menu';

const LABELS: Record<CopySummaryProfileId, string> = {
  triage: 'optCopyProfileTriage',
  report: 'optCopyProfileReport',
};
const HINTS: Record<CopySummaryProfileId, string> = {
  triage: 'optCopyProfileTriageHint',
  report: 'optCopyProfileReportHint',
};

const arrowEl = () => document.getElementById('btn-summary-menu');
const menuEl = () => document.getElementById('summary-menu');
const activeProfile = (): CopySummaryProfileId => popupState.copySummaryConfig?.activeProfile ?? 'triage';

/** Closes the menu; false when it was not open. */
export function closeSummaryMenu(): boolean {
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

async function copySummary(profile: CopySummaryProfileId): Promise<void> {
  const payload = popupState.lastResultPayload;
  if (!payload?.ioc) {
    showCopyToast(t('copySummaryFailed'));
    return;
  }
  const text = buildPopupCopySummary(payload, profile);
  if (!text.trim()) {
    showCopyToast(t('copySummaryEmpty'));
    return;
  }
  try {
    await copyToClipboard(text);
  } catch (err) {
    logPopupError('popup:copySummary', err);
    showCopyToast(t('copySummaryFailed'));
    return;
  }
  showCopyToast(t('copySummaryDoneProfile', { profile: t(LABELS[profile]) }));
  closeSummaryMenu();
  if (profile !== activeProfile()) {
    void rememberProfile(profile).catch((err) => logPopupError('popup:summaryProfile', err));
  }
}

/** The same setting as in Options, so the page panel follows the choice too. */
async function rememberProfile(profile: CopySummaryProfileId): Promise<void> {
  const data = await storageGet([COPY_SUMMARY_CONFIG_KEY, COPY_SUMMARY_FIELDS_KEY]);
  const config = { ...resolveCopySummaryConfigFromStorage(data), activeProfile: profile };
  popupState.copySummaryConfig = config;
  await storageSet({ [COPY_SUMMARY_CONFIG_KEY]: config });
}

function openSummaryMenu(): void {
  const menu = menuEl();
  if (!menu) {
    return;
  }
  closeSiemMenu();
  menu.replaceChildren(
    ...(['triage', 'report'] as const).map((profile) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'siem-platform summary-profile';
      button.setAttribute('aria-pressed', String(profile === activeProfile()));
      const name = document.createElement('span');
      name.textContent = t(LABELS[profile]);
      const hint = document.createElement('span');
      hint.className = 'summary-profile-hint';
      hint.textContent = t(HINTS[profile]);
      button.append(name, hint);
      button.addEventListener('click', () => void copySummary(profile));
      return button;
    }),
  );
  menu.hidden = false;
  arrowEl()?.setAttribute('aria-expanded', 'true');
  menu.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
}

export function wireSummaryMenu(): void {
  document.getElementById('btn-copy-summary')?.addEventListener('click', () => void copySummary(activeProfile()));
  arrowEl()?.addEventListener('click', () => {
    if (!closeSummaryMenu()) {
      openSummaryMenu();
    }
  });
  document.getElementById('summary-action')?.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowUp' && menuEl()?.hidden) {
      event.preventDefault();
      openSummaryMenu();
    }
  });
  document.getElementById('btn-siem-menu')?.addEventListener('click', closeSummaryMenu);
}
