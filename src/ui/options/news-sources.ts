// Options — News Sources sekmesi: katalog kaynaklarını aktif/pasif ile yönetir.

import { newsSourceCategoryLabel } from '@/i18n/news-category';
import { sendMessage } from '@/messaging/protocol';
import { STORAGE_KEYS } from '@/shared/core';
import {
  defaultNewsSourcePrefs,
  getCatalogSourceById,
  NEWS_SOURCE_CATALOG,
  sanitizeNewsSourcePrefs,
  type NewsSourcePrefs,
} from '@/shared/news-sources';
import { storageGet, storageSet } from '@/shared/storage-gateway';

import { resetFormDirtyState, withFormSubmit } from './form-dirty';
import { dom } from './state';
import { t } from './settings';

let workingPrefs: NewsSourcePrefs = defaultNewsSourcePrefs();

function isSourceEnabled(id: string): boolean {
  return !workingPrefs.disabled.includes(id);
}

function parsePrefsFromForm(form: HTMLFormElement): NewsSourcePrefs {
  const orderRaw = form.querySelector<HTMLInputElement>('input[name="newsSourceOrder"]')?.value ?? '';
  const disabledRaw =
    form.querySelector<HTMLInputElement>('input[name="newsSourceDisabled"]')?.value ?? '';
  return sanitizeNewsSourcePrefs({
    order: orderRaw ? orderRaw.split(',') : [],
    disabled: disabledRaw ? disabledRaw.split(',') : [],
  });
}

function toggleSource(id: string, enabled: boolean): void {
  const disabled = new Set(workingPrefs.disabled);
  if (enabled) {
    disabled.delete(id);
  } else {
    disabled.add(id);
  }
  workingPrefs = { ...workingPrefs, disabled: [...disabled] };
  // Not the whole list: that would take the focus off this switch.
  paintActiveCount();
  markNewsSourcesDirty();
}

function syncNewsSourcesHiddenFields(): void {
  const form = dom.newsSourcesForm;
  if (!form) {
    return;
  }
  let orderInput = form.querySelector<HTMLInputElement>('input[name="newsSourceOrder"]');
  if (!orderInput) {
    orderInput = document.createElement('input');
    orderInput.type = 'hidden';
    orderInput.name = 'newsSourceOrder';
    form.appendChild(orderInput);
  }
  let disabledInput = form.querySelector<HTMLInputElement>('input[name="newsSourceDisabled"]');
  if (!disabledInput) {
    disabledInput = document.createElement('input');
    disabledInput.type = 'hidden';
    disabledInput.name = 'newsSourceDisabled';
    form.appendChild(disabledInput);
  }
  orderInput.value = workingPrefs.order.join(',');
  disabledInput.value = workingPrefs.disabled.join(',');
}

function markNewsSourcesDirty(): void {
  syncNewsSourcesHiddenFields();
  const form = dom.newsSourcesForm;
  if (!form) {
    return;
  }
  form.dispatchEvent(new Event('input', { bubbles: true }));
}

function setAllSourcesEnabled(enabled: boolean): void {
  workingPrefs = enabled
    ? { ...workingPrefs, disabled: [] }
    : { ...workingPrefs, disabled: [...workingPrefs.order] };
  renderNewsSourcesList();
  markNewsSourcesDirty();
}

function buildSourceRow(id: string): HTMLLIElement {
  const source = getCatalogSourceById(id);
  const li = document.createElement('li');
  li.className = 'news-source-row';
  li.dataset.sourceId = id;

  const toggleLabel = document.createElement('label');
  toggleLabel.className = 'pro-mode-toggle mini-toggle mini-toggle--has-hint news-source-enable-toggle';

  const copy = document.createElement('span');
  copy.className = 'pro-mode-copy news-source-copy';
  const title = document.createElement('span');
  title.className = 'pro-mode-title news-source-name';
  title.textContent = source?.name ?? id;
  const meta = document.createElement('span');
  meta.className = 'field-hint news-source-meta';
  meta.textContent = source
    ? `${newsSourceCategoryLabel(source.category)} · ${source.url}`
    : '';
  copy.appendChild(title);
  copy.appendChild(meta);

  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  toggle.checked = isSourceEnabled(id);
  toggle.addEventListener('change', () => toggleSource(id, toggle.checked));
  const switchWrap = document.createElement('span');
  switchWrap.className = 'switch';
  const track = document.createElement('span');
  track.className = 'switch-track';
  track.setAttribute('aria-hidden', 'true');
  const thumb = document.createElement('span');
  thumb.className = 'switch-thumb';
  track.appendChild(thumb);
  switchWrap.appendChild(toggle);
  switchWrap.appendChild(track);

  toggleLabel.appendChild(copy);
  toggleLabel.appendChild(switchWrap);
  li.appendChild(toggleLabel);
  return li;
}

/** News Sources listesini mevcut workingPrefs ile yeniden çizer. */
export function renderNewsSourcesList(): void {
  const list = dom.newsSourcesList;
  if (!list) {
    return;
  }
  list.replaceChildren();
  const order = workingPrefs.order.filter((id) => !!getCatalogSourceById(id));
  list.append(...order.map((id) => buildSourceRow(id)));
  paintActiveCount();
}

function paintActiveCount(): void {
  const countEl = dom.newsSourcesActiveCount;
  if (countEl) {
    const active = workingPrefs.order.filter((id) => !!getCatalogSourceById(id) && isSourceEnabled(id)).length;
    countEl.textContent = t('optNewsSourcesActiveCount', {
      active: String(active),
      total: String(NEWS_SOURCE_CATALOG.length),
    });
  }
}

/** Form snapshot'ından workingPrefs'i geri yükler (revert/discard). */
export function revertNewsSourcePrefsFromForm(): void {
  const form = dom.newsSourcesForm;
  if (!form) {
    return;
  }
  workingPrefs = parsePrefsFromForm(form);
  renderNewsSourcesList();
  syncNewsSourcesHiddenFields();
}

/** workingPrefs'i storage ham değerinden uygular ve listeyi çizer. */
export function hydrateNewsSourcePrefs(raw: unknown): void {
  workingPrefs = sanitizeNewsSourcePrefs(raw);
  renderNewsSourcesList();
  syncNewsSourcesHiddenFields();
}

/** Storage'dan news source tercihlerini yükler. */
export async function loadNewsSourcePrefsToForm(): Promise<void> {
  const data = await storageGet([STORAGE_KEYS.newsSourcePrefs]);
  hydrateNewsSourcePrefs(data[STORAGE_KEYS.newsSourcePrefs]);
  resetFormDirtyState('news-sources-form');
}

/** Form submit ile tercihleri kaydeder. */
export async function saveNewsSourcePrefsFromForm(): Promise<void> {
  const submitBtn =
    dom.newsSourcesForm?.querySelector<HTMLButtonElement>('button[type="submit"]') ?? null;
  withFormSubmit(
    'news-sources-form',
    submitBtn,
    async () => {
      await storageSet({
        [STORAGE_KEYS.newsSourcePrefs]: sanitizeNewsSourcePrefs(workingPrefs),
        [STORAGE_KEYS.newsCache]: [],
        [STORAGE_KEYS.newsFetchedAt]: 0,
      });
      void sendMessage('REFRESH_NEWS', undefined).catch((err) => {
        // background refresh is best-effort after save
        console.error(
          '[SkuldSight:options:news:refresh]',
          err instanceof Error ? err.name : 'Error',
        );
      });
    },
    {
      successToastKey: 'optNewsSourcesSaved',
      errToastKey: 'optNewsSourcesSaveError',
      logTag: 'newsSourcesSave',
    },
  );
}

/** Varsayılan katalog tercihlerine döner. */
export function resetNewsSourcePrefsToDefaults(): void {
  workingPrefs = defaultNewsSourcePrefs();
  renderNewsSourcesList();
  markNewsSourcesDirty();
}

/** News Sources form olaylarını bağlar. */
export function bindNewsSourcesForm(): void {
  dom.newsSourcesForm?.addEventListener('news-sources-revert', () => {
    revertNewsSourcePrefsFromForm();
  });
  dom.newsSourcesForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    void saveNewsSourcePrefsFromForm();
  });
  dom.btnResetNewsSources?.addEventListener('click', () => {
    resetNewsSourcePrefsToDefaults();
  });
  dom.btnEnableAllNewsSources?.addEventListener('click', () => {
    setAllSourcesEnabled(true);
  });
  dom.btnDisableAllNewsSources?.addEventListener('click', () => {
    setAllSourcesEnabled(false);
  });
  renderNewsSourcesList();
}

/** Storage değişikliğinde listeyi senkronize eder. */
export function applyNewsSourcePrefsFromStorage(raw: unknown): void {
  hydrateNewsSourcePrefs(raw);
}
