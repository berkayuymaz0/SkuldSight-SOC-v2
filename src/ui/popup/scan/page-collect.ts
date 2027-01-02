// "Sayfa" sekmesi: açık sayfanın IoC listesi. Satır tekil tarama açar; kutular toplu tarama ve kopyalama içindir.

import { pluralKey, t } from '@/i18n';
import { defangIoc } from '@/core/ioc/defang';
import { MAX_BATCH_LINES } from '@/messaging';
import { iocKindLabel } from '@/shared/ioc';
import type { IntegrationRateLimitConfig } from '@/shared/rate-limits';
import type { CollectedIoc, CollectedPage, PageCve } from '@/shared/scan/page-collect';
import { batchMinutes, readVtPacing } from '@/shared/scan/vt-pace';
import { createUiIcon } from '@/shared/ui-icons';
import {
  copyToClipboard,
  isScanBusy,
  showCopyToast,
} from '@/ui/popup/helpers';
import { logPopupError } from '@/ui/popup/helpers/safe-log';
import { setActiveTab, setPageTabHandler } from '@/ui/popup/feeds';
import { markNote } from '@/ui/popup/note-marks';
import { threatLabelFromLevel } from '@/ui/popup/result';
import { scannedLevel } from '@/ui/popup/scanned-iocs';
import { dom, popupState } from '@/ui/popup/state';
import { showVulnTab } from '@/ui/popup/vulns/show';

import { validateBatchLines } from './file-input';
import { collectFromTab } from './page-collect-port';
import { paintPageMarking, wirePageMarking } from './page-marking';
import { watchPage, type WatchedTab } from './page-watch';
import { scanValues } from './single-scan';

const KINDS = ['ip', 'domain', 'url', 'file'] as const;
type Filter = CollectedIoc['kind'] | 'cve' | 'all';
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

/** In the order of the list: first what the text shows, then link targets. */
function shownItems(): CollectedIoc[] {
  const shown = (page?.items ?? []).filter((ioc) => filter === 'all' || ioc.kind === filter);
  return [...shown.filter((ioc) => !ioc.link), ...shown.filter((ioc) => ioc.link)];
}

/** Looked up in Heimdal when pressed; they take no part in ticks and scans. */
function shownCves(): PageCve[] {
  return filter === 'all' || filter === 'cve' ? page?.cves ?? [] : [];
}

/** "Select all" and "copy all": no well-known services or link targets, unless nothing else is shown. */
function bulkItems(): CollectedIoc[] {
  const shown = shownItems();
  const notable = shown.filter((ioc) => !ioc.common && !ioc.link);
  return notable.length ? notable : shown;
}

function selectedItems(): CollectedIoc[] {
  return (page?.items ?? []).filter((ioc) => selected.has(ioc.key));
}

function estimateText(items: readonly CollectedIoc[]): string {
  if (!vtPacing || !items.length) {
    return '';
  }
  const minutes = batchMinutes(items.length, vtPacing);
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
  const onlyCves = !shownItems().length;
  panel?.querySelector('.page-collect-all')?.toggleAttribute('hidden', onlyCves);
  panel?.querySelector('.page-collect-safe')?.toggleAttribute('hidden', onlyCves && !items.length);
  const copied = copyValues(false).length;
  copy.textContent = t(items.length ? 'collectCopyN' : 'collectCopyAllN', { n: copied });
  const over = items.length > 0 && !limit.ok;
  const keep = panel?.querySelector<HTMLButtonElement>('.page-collect-keep');
  if (keep) {
    keep.hidden = items.length <= MAX_BATCH_LINES;
    keep.textContent = t('collectKeepFirst', { n: MAX_BATCH_LINES });
  }
  status.textContent = over
    ? t(limit.errorKey, limit.errorVars)
    : items.length ? estimateText(items) : t(onlyCves ? 'collectCveHowTo' : 'collectHowTo');
  status.classList.toggle('is-over', over);
  const shown = shownItems();
  const ticked = shown.filter((ioc) => selected.has(ioc.key)).length;
  all.checked = shown.length > 0 && bulkItems().every((ioc) => selected.has(ioc.key));
  all.indeterminate = ticked > 0 && !all.checked;
}

/** The row opens a single scan; its checkbox only adds the IoC to the batch. */
function renderRow(ioc: CollectedIoc): HTMLLIElement {
  const row = el('li', 'page-collect-row');
  row.dataset.key = ioc.key;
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
    markOpened(ioc.key, open);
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
  const noteSlot = el('span', 'page-collect-note');
  open.append(noteSlot);
  markNote(noteSlot, ioc.value);
  const level = scannedLevel(ioc.value);
  if (level) {
    const verdict = el('span', `page-collect-verdict recent-sev is-${level}`, threatLabelFromLevel(level));
    open.setAttribute('aria-label', `${t('collectOpenAria', { value: ioc.value })}, ${verdict.textContent}`);
    open.append(verdict);
  }
  open.append(el('span', 'page-collect-kind', iocKindLabel(ioc.kind, t)), createUiIcon('search', 13));
  row.append(pick, open);
  return row;
}

/** Marks the row pressed last, so the reader finds the place again. */
function markOpened(key: string, open: HTMLElement): void {
  openedKey = key;
  panelEl()?.querySelectorAll('.page-collect-open[aria-current]').forEach((other) => {
    other.removeAttribute('aria-current');
  });
  open.setAttribute('aria-current', 'true');
}

function renderCveRow({ value, count }: PageCve): HTMLLIElement {
  const key = `cve:${value}`;
  const row = el('li', 'page-collect-row is-cve');
  row.dataset.key = key;
  const open = button('page-collect-open', '', () => {
    markOpened(key, open);
    showVulnTab(value);
    dom.tabVulns?.focus();
  });
  open.setAttribute('aria-label', t('collectCveOpenAria', { cve: value }));
  if (key === openedKey) open.setAttribute('aria-current', 'true');
  // Stands where the other rows have their checkbox: a CVE is looked up, not ticked.
  open.append(createUiIcon('bug', 14), el('span', 'page-collect-value', value));
  if (count > 1) open.append(el('span', 'page-collect-count', `×${count}`));
  row.append(open);
  return row;
}

function renderList(): void {
  const list = panelEl()?.querySelector('.page-collect-list');
  const items = shownItems();
  const rows = items.map(renderRow);
  const firstLink = items.findIndex((ioc) => ioc.link);
  if (firstLink >= 0) {
    rows.splice(firstLink, 0, el('li', 'page-collect-group', t('collectLinkTargets', { n: items.length - firstLink })));
  }
  const cves = shownCves();
  if (cves.length) {
    rows.unshift(el('li', 'page-collect-group', t('collectCves', { n: cves.length })), ...cves.map(renderCveRow));
    if (firstLink !== 0 && items.length) {
      rows.splice(cves.length + 1, 0, el('li', 'page-collect-group', t('collectIocs', { n: firstLink < 0 ? items.length : firstLink })));
    }
  }
  list?.replaceChildren(...rows);
  const opened = openedKey && rows.find((row) => row.dataset.key === openedKey);
  setCurrentRow(opened || rows.find((row) => row.dataset.key));
  syncSelection();
}

/** One row takes part in the Tab order; the arrow keys move it. A page can have a thousand rows. */
function setCurrentRow(current: HTMLElement | undefined): void {
  current?.parentElement?.querySelectorAll<HTMLElement>('.page-collect-row').forEach((row) => {
    row.querySelectorAll<HTMLElement>('input, button').forEach((control) => {
      control.tabIndex = row === current ? 0 : -1;
    });
  });
}

function moveInList(event: KeyboardEvent): void {
  const from = event.target as HTMLElement;
  const rows = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.page-collect-row')];
  const at = rows.findIndex((row) => row.contains(from));
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[event.key];
  const row = to === undefined || at < 0 ? undefined : rows[to];
  if (!row) {
    return;
  }
  event.preventDefault();
  setCurrentRow(row);
  (row.querySelector<HTMLElement>(from.localName) ?? row.querySelector('button'))?.focus();
}

function renderFilters(items: readonly CollectedIoc[]): HTMLElement {
  const group = el('div', 'page-collect-filters');
  const cves = page?.cves ?? [];
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', t('collectFilterAria'));
  const present = KINDS.filter((kind) => items.some((ioc) => ioc.kind === kind));
  const choices: Array<[Filter, string, number]> = [
    ['all', t('collectFilterAll'), items.length + cves.length],
    ...(cves.length ? [['cve', 'CVE', cves.length] as [Filter, string, number]] : []),
    ...present.map((kind): [Filter, string, number] => [
      kind,
      iocKindLabel(kind, t),
      items.filter((ioc) => ioc.kind === kind).length,
    ]),
  ];
  for (const [id, label, n] of choices) {
    const chip = button('page-collect-filter', `${label} `, () => {
      filter = id;
      group.querySelectorAll('button').forEach((other) => {
        other.setAttribute('aria-pressed', String(other === chip));
      });
      renderList();
    });
    chip.append(el('span', 'page-collect-filter-count', String(n)));
    chip.setAttribute('aria-pressed', String(filter === id));
    group.append(chip);
  }
  return group;
}

function startScan(values: readonly string[]): boolean {
  if (isScanBusy()) {
    showCopyToast(t('scanBusyNotice'));
    return false;
  }
  // The list and its ticks stay on the Page tab.
  setActiveTab('scan');
  dom.tabScan?.focus();
  return scanValues(values);
}

/** The ticked IoCs, or what "select all" would tick. */
function copyItems(): CollectedIoc[] {
  return selected.size ? selectedItems() : bulkItems();
}

/** The ticked or shown IoCs; the CVEs when the list shows nothing else. */
function copyValues(defang: boolean): string[] {
  const items = copyItems();
  return items.length
    ? items.map((ioc) => (defang ? defangIoc(ioc.value, ioc.kind) : ioc.value))
    : shownCves().map(({ value }) => value);
}

function copyIocs(defang: boolean): void {
  const values = copyValues(defang);
  const copied = copyItems().length ? 'collectCopied' : 'collectCveCopied';
  void copyToClipboard(values.join('\n'))
    .then(() => showCopyToast(t(pluralKey(copied, values.length), { n: values.length })))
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
      return t(page?.truncated || !page?.pageHost ? 'collectEmptyIncomplete' : 'collectEmpty');
    case 'unreadable':
      return t('collectUnreadable');
    case 'ready': {
      const n = page?.items.length ?? 0;
      const cves = page?.cves.length ?? 0;
      if (!n) return t(pluralKey('collectCveTitle', cves), { n: cves });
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
  void paintPageMarking(page?.pageHost ?? '').catch((err) => logPopupError('popup:pageMarking', err));
}

const isEmpty = ({ items, cves }: CollectedPage): boolean => !items.length && !cves.length;

function renderBody(): void {
  const panel = panelEl();
  if (!panel) {
    return;
  }
  panel.hidden = !page || isEmpty(page);
  if (!page || isEmpty(page)) {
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

  const list = el('ul', 'page-collect-list');
  list.setAttribute('aria-label', t('collectListAria'));
  list.addEventListener('keydown', moveInList);
  list.addEventListener('focusin', (event) => {
    setCurrentRow((event.target as HTMLElement).closest<HTMLElement>('.page-collect-row') ?? undefined);
  });
  const status = el('p', 'page-collect-status');
  status.setAttribute('aria-live', 'polite');
  const actions = el('div', 'page-collect-actions');
  const safe = button('btn btn-secondary btn-small page-collect-safe', '[.]', () => copyIocs(true));
  safe.title = t('collectCopySafe');
  safe.setAttribute('aria-label', t('collectCopySafe'));
  const keep = button('btn btn-secondary btn-small page-collect-keep', '', () => {
    selectedItems().slice(MAX_BATCH_LINES).forEach((ioc) => selected.delete(ioc.key));
    renderList();
    panel.querySelector<HTMLElement>('.page-collect-scan')?.focus();
  });
  actions.append(
    button('btn btn-primary btn-small page-collect-scan', '', () => startScan(selectedItems().map((ioc) => ioc.value))),
    button('btn btn-secondary btn-small page-collect-copy', '', () => copyIocs(false)),
    safe,
    keep,
    status,
  );

  // "Select all" stays in view above the rows; its explanation scrolls with them.
  const card = el('div', 'page-collect-card');
  const scroller = el('div', 'page-collect-scroll scroll-area');
  scroller.append(list);
  card.append(all, scroller);
  const parts: HTMLElement[] = [renderFilters(items), card];
  if (items.some((ioc) => ioc.common || ioc.link)) {
    scroller.append(el('p', 'page-collect-hint', t('collectCommonHint')));
  }
  if (truncated || !page.pageHost) {
    parts.push(el('p', 'page-collect-hint is-warn', t(page.pageHost ? 'collectTruncated' : 'collectIncomplete')));
  }
  panel.replaceChildren(...parts, actions);
  renderList();
}

/** Redraws the tab in the new language. */
export function repaintPageCollect(): void {
  paintHead();
  renderBody();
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
  if (!samePage || !(filter === 'cve' ? found.cves.length : found.items.some((ioc) => ioc.kind === filter))) {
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
    watchPage(tab, (changed, settled) => {
      stale = changed;
      paintHead();
      const unread = view === 'unreadable' || view === 'empty';
      // Ticks are work in progress: then the note asks first. Only a side panel gets here.
      if (settled && (changed || unread) && !selected.size && popupState.activeTab === 'page') {
        void readPage();
      }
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
  view = !found ? 'unreadable' : isEmpty(found) ? 'empty' : 'ready';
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
  // Scans that finished meanwhile show their verdict; the reader is back at the row used last.
  renderList();
  panelEl()?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest' });
}

export function wirePageCollect(): void {
  wirePageMarking();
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
