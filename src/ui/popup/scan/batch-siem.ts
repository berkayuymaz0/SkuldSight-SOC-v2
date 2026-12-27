// Toplu sonuçtaki zararlı ve şüpheli göstergeler için türe göre tek SIEM sorgusu.

import { detectIoc } from '@/core/ioc/detect';
import { t } from '@/i18n';
import { iocKindLabel } from '@/shared/ioc';
import {
  isSiemPlatform,
  renderSiemBulkQuery,
  SIEM_KINDS,
  SIEM_PLATFORM_LABELS,
  SIEM_PLATFORMS,
  type SiemKind,
  type SiemPlatform,
} from '@/shared/siem';
import { copyToClipboard, showCopyToast } from '@/ui/popup/helpers';
import { logPopupError } from '@/ui/popup/helpers/safe-log';
import { lastSiemPlatform, readSiemSettings, rememberSiemPlatform } from '@/ui/popup/result/siem-menu';
import { popupState } from '@/ui/popup/state';

const selectEl = () => document.getElementById('batch-siem-platform') as HTMLSelectElement | null;

function flagged(kind: SiemKind): string[] {
  return popupState.lastBatchExportRows
    .filter(({ threat, ioc }) => ['malicious', 'suspicious'].includes(threat) && detectIoc(ioc).kind === kind)
    .map(({ ioc }) => ioc);
}

const platform = (): SiemPlatform => {
  const value = selectEl()?.value;
  return isSiemPlatform(value) ? value : (lastSiemPlatform() ?? 'kql');
};

async function copyBulk(kind: SiemKind): Promise<void> {
  const chosen = platform();
  const iocs = flagged(kind);
  try {
    const { days } = await readSiemSettings();
    await copyToClipboard(renderSiemBulkQuery({ platform: chosen, kind, iocs, days }));
  } catch (err) {
    logPopupError('popup:batchSiemCopy', err);
    showCopyToast(t('siemCopyFailed'));
    return;
  }
  rememberSiemPlatform(chosen);
  showCopyToast(t('batchSiemCopied', { platform: SIEM_PLATFORM_LABELS[chosen], n: iocs.length }));
}

/** Follows the table of the last run; saved runs fill the same table. */
export async function syncBatchSiem(hasTable: boolean): Promise<void> {
  const root = document.getElementById('batch-siem');
  const select = selectEl();
  const kindsEl = document.getElementById('batch-siem-kinds');
  if (!root || !select || !kindsEl) {
    return;
  }
  const kinds = hasTable ? SIEM_KINDS.filter((kind) => flagged(kind).length) : [];
  root.hidden = !kinds.length;
  if (!kinds.length) {
    return;
  }
  if (!select.options.length) {
    select.append(...SIEM_PLATFORMS.map((id) => {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = SIEM_PLATFORM_LABELS[id];
      return option;
    }));
    select.value = lastSiemPlatform() ?? 'kql';
    select.addEventListener('change', () => void paintNote());
  }
  kindsEl.replaceChildren(
    ...kinds.map((kind) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'batch-filter';
      button.textContent = `${iocKindLabel(kind, t)} ${flagged(kind).length}`;
      button.setAttribute('aria-label', t('batchSiemCopyAria', { kind: iocKindLabel(kind, t), n: flagged(kind).length }));
      button.addEventListener('click', () => void copyBulk(kind));
      return button;
    }),
  );
  await paintNote();
}

/** Someone with templates of their own would expect them here too. */
async function paintNote(): Promise<void> {
  const note = document.getElementById('batch-siem-note');
  const { overrides } = await readSiemSettings();
  if (note) {
    note.hidden = !Object.keys(overrides[platform()] ?? {}).length;
  }
}
