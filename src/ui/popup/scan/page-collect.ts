// "Sayfa" sekmesi: açık sayfanın IoC listesi. Satır tekil tarama açar; kutular toplu tarama ve kopyalama içindir.

import { pluralKey, t } from '@/i18n';
import {
  INTEGRATION_ENABLED_KEY,
  INTEGRATION_ENABLED_KEY_LEGACY,
  normalizeIntegrationEnabledMap,
  resolveIntegrationEnabledRaw,
} from '@/shared/integrations/catalog';
import { iocKindLabel } from '@/shared/ioc';
import { estimateVtCallsForPreset, resolvePresetForKind } from '@/shared/presets';
import {
  DEFAULT_RATE_LIMITS,
  INTEGRATION_RATE_LIMITS_KEY,
  type IntegrationRateLimitConfig,
  type IntegrationRateLimits,
} from '@/shared/rate-limits';
import { saveScanDraft } from '@/shared/scan/input-draft';
import type { CollectedIoc, CollectedPage } from '@/shared/scan/page-collect';
import { storageGet } from '@/shared/storage-gateway';
import { createUiIcon } from '@/shared/ui-icons';
import {
  copyToClipboard,
  getActiveScanPresetId,
  isScanBusy,
  showCopyToast,
} from '@/ui/popup/helpers';
import { logPopupError } from '@/ui/popup/helpers/safe-log';
import { setActiveTab, setPageTabHandler } from '@/ui/popup/feeds';
import { dom, popupState } from '@/ui/popup/state';

import { validateBatchLines } from './file-input';
import { collectFromTab } from './page-collect-port';
import { watchPage, type WatchedTab } from './page-watch';
import { runScan } from './single-scan';

const KINDS = ['ip', 'domain', 'url', 'file'] as const;
type Filter = CollectedIoc['kind'] | 'all';
type View = 'idle' | 'loading' | 'ready' | 'empty' | 'unreadable';

let view: View = 'idle';
/** The last list; it stays on screen while the page is read again. */
let page: CollectedPage | null = null;
let pageTabId: number | null = null;
let stale = false;
/** The row scanned last, so the reader finds the place again. */
let openedKey = '';
let filter: Filter = 'all';
const selected = new Set<string>();
/** Null while VirusTotal is off or its throttle is: no honest estimate then. */
let vtPacing: IntegrationRateLimitConfig | null = null;

const panelEl = () => document.getElementById('page-collect');
const refreshEl = () => document.getElementById('btn-page-refresh') as HTMLButtonElement | null;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function button(className: string, text: string, onClick: () => void): HTMLButtonElement {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

function shownItems(): CollectedIoc[] {
  return (page?.items ?? []).filter((ioc) => filter === 'all' || ioc.kind === filter);
}

/** What "select all" ticks: well-known services stay out unless nothing else is shown. */
function bulkItems(): CollectedIoc[] {
  const shown = shownItems();
  const notable = shown.filter((ioc) => !ioc.common);
  return notable.length ? notable : shown;
}

function selectedItems(): CollectedIoc[] {
  return (page?.items ?? []).filter((ioc) => selected.has(ioc.key));
}

/** Minutes VirusTotal needs for these IoCs at the saved pace. */
export function estimateVtMinutes(
  kinds: readonly string[],
  pacing: IntegrationRateLimitConfig,
  presetId: string,
): number {
  const calls = kinds.reduce(
    (sum, kind) =>
      sum + estimateVtCallsForPreset(resolvePresetForKind(popupState.scanPresets, presetId, kind), kind),
    0,
  );
  return (calls * pacing.intervalMs) / Math.max(1, pacing.intervalCap) / 60_000;
}

function estimateText(items: readonly CollectedIoc[]): string {
  if (!vtPacing || !items.length) {
    return '';
  }
  const minutes = estimateVtMinutes(items.map((ioc) => ioc.kind), vtPacing, getActiveScanPresetId());
  return minutes < 1 ? t('collectEstimateShort') : t('collectEstimate', { n: Math.ceil(minutes) });
}

/** Everything that depends on the ticks; the rows themselves stay, so focus is kept. */
function syncSelection(): void {
  const panel = panelEl();
  const items = selectedItems();
  const limit = validateBatchLines(items.map((ioc) => ioc.value));
  const scan = panel?.querySelector<HTMLButtonElement>('.page-collect-scan');
  const copy = panel?.querySelector<HTMLButtonElement>('.page-collect-copy');
  const status = panel?.querySelector<HTMLElement>('.page-collect-status');
  const all = panel?.querySelector<HTMLInputElement>('.page-collect-all input');
  if (!scan || !copy || !status || !all) {
    return;
  }
  scan.textContent = t(pluralKey('collectScan', items.length), { n: items.length });
  scan.hidden = !items.length;
  scan.disabled = !limit.ok;
  copy.textContent = t(items.length ? 'collectCopy' : 'collectCopyAll');
  const over = items.length > 0 && !limit.ok;
  status.textContent = over
    ? t(limit.errorKey, limit.errorVars)
    : items.length ? estimateText(items) : t('collectHowTo');
  status.classList.toggle('is-over', over);
  const shown = shownItems();
  const ticked = shown.filter((ioc) => selected.has(ioc.key)).length;
  all.checked = shown.length > 0 && bulkItems().every((ioc) => selected.has(ioc.key));
  all.indeterminate = ticked > 0 && !all.checked;
}

/** The row opens a single scan; its checkbox only adds the IoC to the batch. */
function renderRow(ioc: CollectedIoc): HTMLLIElement {
  const row = el('li', 'page-collect-row');
  const pick = el('label', 'page-collect-pick');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = selected.has(ioc.key);
  box.setAttribute('aria-label', t('collectPickAria', { value: ioc.value }));
  box.addEventListener('change', () => {
    if (box.checked) {
      selected.add(ioc.key);
    } else {
      selected.delete(ioc.key);
    }
    syncSelection();
  });
  pick.append(box);

  const open = button('page-collect-open', '', () => {
    if (!startScan([ioc.value])) {
      return;
    }
    openedKey = ioc.key;
    panelEl()?.querySelectorAll('.page-collect-open[aria-current]').forEach((other) => {
      other.removeAttribute('aria-current');
    });
    open.setAttribute('aria-current', 'true');
  });
  open.title = ioc.value;
  open.setAttribute('aria-label', t('collectOpenAria', { value: ioc.value }));
  if (ioc.key === openedKey) {
    open.setAttribute('aria-current', 'true');
  }
  const value = el('span', 'page-collect-value', ioc.value);
  value.classList.toggle('is-common', ioc.common);
  open.append(value);
  if (ioc.count > 1) {
    open.append(el('span', 'page-collect-count', `×${ioc.count}`));
  }
  open.append(el('span', 'page-collect-kind', iocKindLabel(ioc.kind, t)), createUiIcon('search', 13));
  row.append(pick, open);
  return row;
}

function renderList(): void {
  const list = panelEl()?.querySelector('.page-collect-list');
  list?.replaceChildren(...shownItems().map(renderRow));
  syncSelection();
}

function renderFilters(items: readonly CollectedIoc[]): HTMLElement {
  const group = el('div', 'page-collect-filters');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', t('collectFilterAria'));
  const present = KINDS.filter((kind) => items.some((ioc) => ioc.kind === kind));
  const choices: Array<[Filter, string, number]> = [
    ['all', t('collectFilterAll'), items.length],
    ...present.map((kind): [Filter, string, number] => [
      kind,
      iocKindLabel(kind, t),
      items.filter((ioc) => ioc.kind === kind).length,
    ]),
  ];
  for (const [id, label, n] of choices) {
    const chip = button('page-collect-filter', `${label} ${n}`, () => {
      filter = id;
      group.querySelectorAll('button').forEach((other) => {
        other.setAttribute('aria-pressed', String(other === chip));
      });
      renderList();
    });
    chip.setAttribute('aria-pressed', String(filter === id));
    group.append(chip);
  }
  return group;
}

/** One value opens the single result, more start a batch. False when a scan is already running. */
function startScan(values: readonly string[]): boolean {
  if (isScanBusy()) {
    showCopyToast(t('scanBusyNotice'));
    return false;
  }
  if (!values.length || !dom.input) {
    return false;
  }
  // A list typed on the Scan tab and not scanned yet is not ours to throw away.
  const typed = popupState.inputHasDraft ? dom.input.value : '';
  dom.input.value = values.join('\n');
  popupState.inputHasDraft = true;
  // The list and its ticks stay on the Page tab.
  setActiveTab('scan');
  dom.tabScan?.focus();
  runScan();
  if (typed.trim()) {
    dom.input.value = typed;
    popupState.inputHasDraft = true;
    void saveScanDraft(typed).catch((err) => logPopupError('popup:draftSave', err));
  }
  return true;
}

/** The ticked IoCs, or everything shown while nothing is ticked. */
function copyIocs(): void {
  const items = selected.size ? selectedItems() : shownItems();
  void copyToClipboard(items.map((ioc) => ioc.value).join('\n'))
    .then(() => showCopyToast(t(pluralKey('collectCopied', items.length), { n: items.length })))
    .catch((err) => {
      logPopupError('popup:collectCopy', err);
      showCopyToast(t('copySummaryFailed'));
    });
}

function statusText(): string {
  switch (view) {
    case 'loading':
      return t('collectRunning');
    case 'empty':
      return t('collectEmpty');
    case 'unreadable':
      return t('collectUnreadable');
    case 'ready': {
      const n = page?.items.length ?? 0;
      return t(pluralKey('collectTitle', n), { n });
    }
    default:
      return '';
  }
}

/** Host, status line and the "different page" note. */
function paintHead(): void {
  const host = document.getElementById('page-host');
  if (host) {
    host.textContent = page?.pageHost ?? '';
    host.title = host.textContent;
    host.hidden = !host.textContent;
  }
  const status = document.getElementById('page-status');
  if (status) {
    status.textContent = statusText();
    status.classList.toggle('is-message', view !== 'ready');
  }
  const note = document.getElementById('page-stale');
  if (note) {
    note.hidden = !stale || view === 'loading';
  }
  refreshEl()?.setAttribute('aria-busy', String(view === 'loading'));
}

function renderBody(): void {
  const panel = panelEl();
  if (!panel) {
    return;
  }
  panel.hidden = !page?.items.length;
  if (!page?.items.length) {
    panel.replaceChildren();
    return;
  }
  const { items, truncated } = page;

  const all = el('label', 'page-collect-all');
  const allBox = document.createElement('input');
  allBox.type = 'checkbox';
  allBox.addEventListener('change', () => {
    for (const ioc of allBox.checked ? bulkItems() : shownItems()) {
      if (allBox.checked) {
        selected.add(ioc.key);
      } else {
        selected.delete(ioc.key);
      }
    }
    renderList();
  });
  all.append(allBox, el('span', '', t('collectSelectShown')));

  const list = el('ul', 'page-collect-list scroll-area');
  list.setAttribute('aria-label', t('collectListAria'));
  const status = el('p', 'page-collect-status');
  status.setAttribute('aria-live', 'polite');
  const actions = el('div', 'page-collect-actions');
  actions.append(
    button('btn btn-primary btn-small page-collect-scan', '', () => startScan(selectedItems().map((ioc) => ioc.value))),
    button('btn btn-secondary btn-small page-collect-copy', '', copyIocs),
    status,
  );

  const parts: HTMLElement[] = [renderFilters(items), all, list];
  if (items.some((ioc) => ioc.common)) {
    parts.push(el('p', 'page-collect-hint', t('collectCommonHint')));
  }
  if (truncated) {
    parts.push(el('p', 'page-collect-hint is-warn', t('collectTruncated')));
  }
  panel.replaceChildren(...parts, actions);
  renderList();
}

/** Redraws the tab in the new language. */
export function repaintPageCollect(): void {
  paintHead();
  renderBody();
}

async function readVtPacing(): Promise<IntegrationRateLimitConfig | null> {
  const data = await storageGet([
    INTEGRATION_RATE_LIMITS_KEY,
    INTEGRATION_ENABLED_KEY,
    INTEGRATION_ENABLED_KEY_LEGACY,
  ]);
  if (normalizeIntegrationEnabledMap(resolveIntegrationEnabledRaw(data)).vt === false) {
    return null;
  }
  const saved = data[INTEGRATION_RATE_LIMITS_KEY] as Partial<IntegrationRateLimits> | undefined;
  const pacing = saved?.vt ?? DEFAULT_RATE_LIMITS.vt;
  return pacing?.enabled ? pacing : null;
}

/** Ticks survive a refresh of the same page; another page starts without any. */
function takePage(found: CollectedPage, tabId: number): void {
  const samePage = !!page && pageTabId === tabId && page.pageHost === found.pageHost;
  const ticked = samePage ? found.items.filter((ioc) => selected.has(ioc.key)) : [];
  page = found;
  pageTabId = tabId;
  selected.clear();
  ticked.forEach((ioc) => selected.add(ioc.key));
  if (!samePage) {
    openedKey = '';
  }
  if (!samePage || !found.items.some((ioc) => ioc.kind === filter)) {
    filter = 'all';
  }
}

async function activeTab(): Promise<WatchedTab | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id == null ? null : { id: tab.id, windowId: tab.windowId };
}

async function readPage(): Promise<void> {
  if (view === 'loading') {
    return;
  }
  view = 'loading';
  paintHead();
  let found: CollectedPage | null = null;
  try {
    const tab = await activeTab();
    stale = false;
    watchPage(tab, (changed) => {
      stale = changed;
      paintHead();
    });
    if (tab) {
      [found, vtPacing] = await Promise.all([collectFromTab(tab.id), readVtPacing().catch(() => null)]);
    }
    if (tab && found) {
      takePage(found, tab.id);
    }
  } catch (err) {
    logPopupError('popup:collectPage', err);
    found = null;
  }
  if (!found) {
    page = null;
    selected.clear();
  }
  view = !found ? 'unreadable' : found.items.length ? 'ready' : 'empty';
  paintHead();
  renderBody();
}

/** Reads the page unless a list is already there. */
async function openPageTab(): Promise<void> {
  if (view !== 'ready') {
    await readPage();
    return;
  }
  // The pace or the preset may have changed on another tab.
  vtPacing = await readVtPacing().catch(() => null);
  syncSelection();
}

export function wirePageCollect(): void {
  setPageTabHandler(() => void openPageTab());
  refreshEl()?.addEventListener('click', () => void readPage());
  document.getElementById('btn-page-read')?.addEventListener('click', () => {
    // This button goes away with the note.
    refreshEl()?.focus();
    void readPage();
  });
}

export function resetPageCollectForTests(): void {
  view = 'idle';
  page = null;
  pageTabId = null;
  stale = false;
  openedKey = '';
  selected.clear();
}
