// "Sayfa" sekmesinin son satırı: bu sitede işaretleme açık mı, değilse neden, ve nereden değişir.

import { t } from '@/i18n';
import { isSiteExcluded, normalizeContentIocListMode, withSiteExcluded } from '@/shared/page-ioc';
import { storageGet, storageSet } from '@/shared/storage-gateway';
import { openOptions, showCopyToast } from '@/ui/popup/helpers';
import { logPopupError } from '@/ui/popup/helpers/safe-log';

const KEYS = ['vtContentIocBadges', 'vtContentIocListMode', 'vtDomainBadgeBlacklist', 'vtDomainBadgeWhitelist'];

let shownHost = '';
let request = 0;

/** `host` is empty while no page has been read; then only the settings link is useful. */
export async function paintPageMarking(host: string): Promise<void> {
  shownHost = host;
  const mine = ++request;
  const state = document.getElementById('page-marking-state');
  const toggle = document.getElementById('btn-page-marking') as HTMLButtonElement | null;
  if (!state || !toggle) {
    return;
  }
  const data = await storageGet(KEYS);
  if (mine !== request) {
    return;
  }
  const enabled = data.vtContentIocBadges === true;
  const allowlist = normalizeContentIocListMode(data.vtContentIocListMode) === 'whitelist';
  const excluded = !!host && (allowlist
    ? !isSiteExcluded(data.vtDomainBadgeWhitelist, host)
    : isSiteExcluded(data.vtDomainBadgeBlacklist, host));
  state.textContent = !enabled
    ? t('pageMarkingOff')
    : !host ? '' : t(excluded ? 'pageMarkingSiteOff' : 'pageMarkingSiteOn');
  toggle.hidden = !enabled || !host || allowlist ||
    (excluded && withSiteExcluded(data.vtDomainBadgeBlacklist, host, false) === null);
  toggle.textContent = t(excluded ? 'pageMarkingInclude' : 'panelExcludeSite');
  toggle.dataset.excluded = String(excluded);
}

async function toggleSite(): Promise<void> {
  const host = shownHost;
  const exclude = document.getElementById('btn-page-marking')?.dataset.excluded !== 'true';
  const { vtDomainBadgeBlacklist } = await storageGet(['vtDomainBadgeBlacklist']);
  const next = withSiteExcluded(vtDomainBadgeBlacklist, host, exclude);
  if (next !== null) {
    await storageSet({ vtDomainBadgeBlacklist: next });
  }
  await paintPageMarking(host);
}

export function wirePageMarking(): void {
  document.getElementById('btn-page-marking-settings')?.addEventListener('click', () => openOptions('page-badges'));
  document.getElementById('btn-page-marking')?.addEventListener('click', () => {
    void toggleSite().catch((err) => {
      logPopupError('popup:pageMarking', err);
      showCopyToast(t('panelExcludeFailed'));
    });
  });
}
