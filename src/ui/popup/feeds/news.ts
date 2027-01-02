// Siber haber feed'i — kaynak/kategori filtresi, arama ve okundu durumu.

import { pluralKey, t } from '@/i18n';
import { newsSourceCategoryLabel } from '@/i18n/news-category';

import type { FeedItem } from '@/core/schemas/feeds';
import { foldForSearch } from '@/shared/fold-for-search';
import { uniqueNewsKey, type NewsKeyInput } from '@/shared/news-key';
import { parseFeedItem } from '@/shared/feeds/parse-feed-item';
import { STORAGE_KEYS } from '@/shared/core';
import { NEWS_VISIT_KEY } from '@/shared/storage-keys';
import {
  defaultNewsSourcePrefs,
  getCatalogSourceByName,
  resolveActiveNewsSourceNames,
  sanitizeNewsSourcePrefs,
  type NewsSourceCategory,
} from '@/shared/news-sources';
import { newsSourceTagHue } from '@/shared/news-tag-hue';
import { storageGet, storageSet } from '@/shared/storage-gateway';

import { logPopupError } from '@/ui/popup/helpers/safe-log';
import { dom, NEWS_READ_MAP_KEY, NEWS_SEEN_KEYS_KEY, popupState, type FeedPayload } from '@/ui/popup/state';

import {
  appendFragment,
  applySafeExternalLink,
  clearElement,
  sendToBackground,
} from '@/ui/popup/helpers';

import { formatNewsDate, formatNewsDateRelative, formatNewsDateShort, normalizeExternalHttpUrl, setNewsStatus } from './shared';
import { collapseNewsSearchIfEmpty, syncNewsSourceFilterUi } from './news-search-ui';

export type NewsCategoryFilter = 'all' | NewsSourceCategory;

const NEWS_CATEGORIES: NewsCategoryFilter[] = [
  'all',
  'general',
  'vendor',
  'research',
  'government',
];

/** Okundu map üst sınırı — boolean map; en yeni eklenenler korunur. */
export const NEWS_READ_MAP_MAX_ENTRIES = 500;

let enabledNewsSourceNames: string[] = resolveActiveNewsSourceNames(defaultNewsSourcePrefs());
let cachedNewsSourceFilterSig = '';

/** Kaynak filtresi önbelleğini sıfırlar (dil değişimi vb.). */
export function invalidateNewsSourceFilterCache(): void {
  cachedNewsSourceFilterSig = '';
}

/**
 * `vtNewsReadMap` boyutunu sınırlar: insertion order'da en eski girişleri düşürür.
 * Timestamp yok; en son işaretlenenler tutulur.
 */
export function pruneNewsReadMap(
  map: Record<string, boolean>,
  maxEntries = NEWS_READ_MAP_MAX_ENTRIES,
): Record<string, boolean> {
  const keys = Object.keys(map);
  if (keys.length <= maxEntries) {
    return map;
  }
  const keep = keys.slice(-maxEntries);
  const next: Record<string, boolean> = {};
  for (const key of keep) {
    if (map[key]) {
      next[key] = true;
    }
  }
  return next;
}

let newsReadMapWriteChain: Promise<void> = Promise.resolve();

/**
 * Okunmuş haber anahtarlarını storage'a yazar (önce prune).
 * Art arda hızlı tıklamalarda yarış koşulunu önlemek için yazımlar sıraya alınır
 * (bkz. `services/analytics.ts` `enqueueLocalDataWrite`).
 */
function saveNewsReadMap(): void {
  newsReadMapWriteChain = newsReadMapWriteChain
    .then(async () => {
      // Another popup or side panel may have marked items since this one opened.
      const data = await storageGet([NEWS_READ_MAP_KEY]);
      popupState.newsReadMap = pruneNewsReadMap({
        ...((data[NEWS_READ_MAP_KEY] as Record<string, boolean> | undefined) ?? {}),
        ...popupState.newsReadMap,
      });
      await storageSet({ [NEWS_READ_MAP_KEY]: { ...popupState.newsReadMap } });
    })
    .catch((err) => {
      logPopupError('popup:newsReadMapWrite', err);
    });
}

/** Read marks written by another open surface. */
export function applyNewsReadMapFromStorage(raw: unknown): void {
  const incoming = (raw as Record<string, boolean> | undefined) ?? {};
  if (Object.keys(incoming).every((key) => popupState.newsReadMap[key])) {
    return;
  }
  popupState.newsReadMap = { ...popupState.newsReadMap, ...incoming };
  if (popupState.lastNewsPayload) {
    renderNews(popupState.lastNewsPayload);
  }
}

/** Seen-list cap; the feed itself holds at most 120 items. */
const NEWS_SEEN_MAX_KEYS = 500;

/** Items known when this visit to the tab began; null = no visit is open. */
let visitBaseline: Set<string> | null = null;

/** Opening an item closes the popup, so a visit goes on after a short break. */
export const NEWS_VISIT_GAP_MS = 30 * 60 * 1000;

/** The tab was left or the panel hidden: a load after the gap starts a new visit. */
export function endNewsVisit(): void {
  if (visitBaseline) {
    void saveVisit(visitBaseline);
  }
  visitBaseline = null;
}

async function saveVisit(baseline: Set<string>): Promise<void> {
  await chrome.storage.session
    ?.set({ [NEWS_VISIT_KEY]: { at: Date.now(), keys: [...baseline] } })
    .catch((err) => logPopupError('popup:newsVisit', err));
}

async function resumeVisit(): Promise<Set<string> | null> {
  const stored = (await chrome.storage.session?.get(NEWS_VISIT_KEY).catch(() => null))?.[NEWS_VISIT_KEY] as
    | { at?: number; keys?: unknown[] }
    | undefined;
  return stored?.at && Array.isArray(stored.keys) && Date.now() - stored.at < NEWS_VISIT_GAP_MS
    ? new Set(stored.keys.map(String))
    : null;
}

/** Marks what arrived since the last visit, then records everything listed now as seen. */
async function trackNewsVisit(items: readonly FeedItem[]): Promise<void> {
  if (popupState.activeTab !== 'news') {
    return;
  }
  const keys = items.map((item) => uniqueNewsKey(item)).filter(Boolean);
  const data = await storageGet([NEWS_SEEN_KEYS_KEY]);
  const raw = data[NEWS_SEEN_KEYS_KEY];
  const seen = Array.isArray(raw) ? raw.map(String) : null;
  // Very first visit: nothing to compare with, so nothing is called new.
  visitBaseline ??= (await resumeVisit()) ?? new Set(seen ?? keys);
  await saveVisit(visitBaseline);
  popupState.newsNewKeys = {};
  for (const key of keys) {
    if (!visitBaseline.has(key)) {
      popupState.newsNewKeys[key] = true;
    }
  }
  const next = [...new Set([...keys, ...(seen ?? [])])].slice(0, NEWS_SEEN_MAX_KEYS);
  if (!seen || next.join('\n') !== seen.join('\n')) {
    await storageSet({ [NEWS_SEEN_KEYS_KEY]: next });
  }
}

/** Mount hydrate prune sonrası storage yazımını aynı zincire alır. */
export function enqueueNewsReadMapPersist(): void {
  saveNewsReadMap();
}

/** Options'taki aktif kaynak tercihlerini popup filtre listesine uygular. */
export function applyNewsSourceFilterPrefs(raw: unknown): void {
  enabledNewsSourceNames = resolveActiveNewsSourceNames(sanitizeNewsSourcePrefs(raw));
  invalidateNewsSourceFilterCache();
  if (popupState.lastNewsPayload) {
    renderNews(popupState.lastNewsPayload);
  }
}

/** Storage'dan haber kaynağı tercihlerini yükler. */
export async function loadNewsSourceFilterPrefs(): Promise<void> {
  const data = await storageGet([STORAGE_KEYS.newsSourcePrefs]);
  applyNewsSourceFilterPrefs(data[STORAGE_KEYS.newsSourcePrefs]);
}

function resolveItemCategory(item: FeedItem): NewsSourceCategory | '' {
  const raw = item.category;
  if (raw === 'general' || raw === 'vendor' || raw === 'research' || raw === 'government') {
    return raw;
  }
  const fromCatalog = getCatalogSourceByName(item.source);
  return fromCatalog?.category ?? '';
}

/** Kaynak select option'larını aktif katalog tercihleriyle kurar. */
function syncNewsSourceFilterOptions(): void {
  if (!dom.newsSourceFilter) {
    return;
  }
  const sources = [...enabledNewsSourceNames];
  const signature = sources.join('\0');
  const current = dom.newsSourceFilter.value || popupState.newsSourceValue || 'all';

  if (signature !== cachedNewsSourceFilterSig) {
    cachedNewsSourceFilterSig = signature;
    clearElement(dom.newsSourceFilter);
    const optAll = document.createElement('option');
    optAll.value = 'all';
    optAll.textContent = t('newsSourceAll');
    const sourceOptions: HTMLOptionElement[] = [optAll];
    sources.forEach((src) => {
      const opt = document.createElement('option');
      opt.value = src;
      opt.textContent = src;
      sourceOptions.push(opt);
    });
    appendFragment(dom.newsSourceFilter, sourceOptions);
    const sourceSet: Record<string, boolean> = { all: true };
    sources.forEach((src) => {
      sourceSet[src] = true;
    });
    popupState.newsSourceValue = sourceSet[current] ? current : 'all';
    dom.newsSourceFilter.value = popupState.newsSourceValue;
    syncNewsSourceFilterUi();
    return;
  }

  dom.newsSourceFilter.value = popupState.newsSourceValue || 'all';
}

/** Kullanıcı habere tıkladığında okundu olarak işaretler ve yeni rozetini kaldırır. */
function markNewsItemRead(item: NewsKeyInput): void {
  const key = uniqueNewsKey(item);
  if (!key || popupState.newsReadMap[key]) {
    return;
  }
  popupState.newsReadMap[key] = true;
  if (popupState.newsNewKeys[key]) {
    delete popupState.newsNewKeys[key];
  }
  saveNewsReadMap();
}

function resolveNewsEmptyMessage(filterVal: string, q: string, scopedCount: number): string {
  if (enabledNewsSourceNames.length === 0) {
    return t('newsEmptyNoSources');
  }
  if (q || filterVal !== 'all' || popupState.newsCategoryValue !== 'all') {
    return t('newsEmptyFiltered');
  }
  if (scopedCount === 0) {
    return t('newsEmpty');
  }
  return t('newsEmpty');
}

function hasActiveNewsFilters(): boolean {
  return (
    popupState.newsCategoryValue !== 'all' ||
    (popupState.newsSourceValue || 'all') !== 'all' ||
    !!popupState.newsSearchValue.trim()
  );
}

/** Kategori chip'leri ve Clear / sayaç satırını günceller. */
export function syncNewsFilterBarUi(eventCount = 0): void {
  const active = popupState.newsCategoryValue || 'all';
  dom.newsCategoryFilters?.querySelectorAll<HTMLButtonElement>('[data-news-category]').forEach((btn) => {
    const cat = btn.getAttribute('data-news-category') || 'all';
    const isActive = cat === active;
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    // A category without an enabled source can only ever be empty.
    btn.hidden = cat !== 'all' && !isActive && !enabledNewsSourceNames.some((name) => getCatalogSourceByName(name)?.category === cat);
  });
  if (dom.newsEventCount) {
    dom.newsEventCount.textContent = t(pluralKey('newsEventCount', eventCount), { count: String(eventCount) });
  }
  if (dom.btnNewsClearFilters) {
    dom.btnNewsClearFilters.hidden = !hasActiveNewsFilters();
  }
}

/** Aktif filtreleri sıfırlar ve listeyi yeniden çizer. */
export function clearNewsFilters(): void {
  popupState.newsCategoryValue = 'all';
  popupState.newsSourceValue = 'all';
  popupState.newsSearchValue = '';
  if (dom.newsSourceFilter) {
    dom.newsSourceFilter.value = 'all';
  }
  if (dom.newsSearch) {
    dom.newsSearch.value = '';
  }
  syncNewsSourceFilterUi();
  collapseNewsSearchIfEmpty();
  if (popupState.lastNewsPayload) {
    renderNews(popupState.lastNewsPayload);
  } else {
    syncNewsFilterBarUi(0);
  }
}

function setNewsCategoryFilter(category: NewsCategoryFilter): void {
  if (!NEWS_CATEGORIES.includes(category)) {
    return;
  }
  popupState.newsCategoryValue = category;
  if (popupState.lastNewsPayload) {
    renderNews(popupState.lastNewsPayload);
  } else {
    syncNewsFilterBarUi(0);
  }
}

/** Kategori chip ve Clear düğmesi olaylarını bağlar. */
export function wireNewsCategoryFilters(): void {
  dom.newsCategoryFilters?.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-news-category]');
    if (!btn || !dom.newsCategoryFilters?.contains(btn)) {
      return;
    }
    const cat = (btn.getAttribute('data-news-category') || 'all') as NewsCategoryFilter;
    setNewsCategoryFilter(cat);
  });
  dom.btnNewsClearFilters?.addEventListener('click', () => {
    clearNewsFilters();
  });
  syncNewsFilterBarUi(0);
}

/** A shown news row and the text to search for CVE numbers. */
export interface NewsRow {
  row: HTMLElement;
  text: string;
}
let onNewsRendered: (rows: NewsRow[], feedTexts: string[]) => void = () => {};

/** Registered at mount: the Heimdal tab imports from this folder, not the other way round. */
export function setNewsRenderedHandler(handler: typeof onNewsRendered): void {
  onNewsRendered = handler;
}

const newsText = (item: FeedItem): string => `${item.title}\n${item.summary || ''}`;

let lastNewsRenderKeySig = '';

/** Siber haber listesini kaynak/kategori filtresi, arama ve okundu/yeni durumuyla çizer. */
export function renderNews(payload: FeedPayload | null): void {
  if (!dom.newsList || !dom.newsEmpty || !dom.newsUpdatedAt) {
    return;
  }
  popupState.lastNewsPayload = payload;
  const allItems = payload?.items ?? [];
  syncNewsSourceFilterOptions();
  const enabledSet = new Set(enabledNewsSourceNames);
  const scopedItems =
    enabledNewsSourceNames.length > 0
      ? allItems.filter((item) => enabledSet.has(item.source.trim()))
      : [];
  const filterVal = dom.newsSourceFilter ? dom.newsSourceFilter.value : 'all';
  const categoryVal = popupState.newsCategoryValue || 'all';
  const searched = scopedItems.filter((item) => {
    if (filterVal !== 'all' && item.source.trim() !== filterVal) {
      return false;
    }
    if (categoryVal !== 'all' && resolveItemCategory(item) !== categoryVal) {
      return false;
    }
    return true;
  });
  const q = foldForSearch(popupState.newsSearchValue.trim());
  const items = searched.filter((item) => {
    if (!q) {
      return true;
    }
    return foldForSearch(`${item.title}\n${item.summary || ''}\n${item.source}`).includes(q);
  });
  const filtering = hasActiveNewsFilters();
  const keySig = items.map((item) => uniqueNewsKey(item)).join('\0');
  const sameItemSet = keySig.length > 0 && keySig === lastNewsRenderKeySig;
  lastNewsRenderKeySig = keySig;
  dom.newsList.classList.toggle('is-filtering', filtering);
  // Same keys on refresh — skip enter animation storm.
  dom.newsList.classList.toggle('is-same-set', sameItemSet && !filtering);
  clearElement(dom.newsList);
  syncNewsFilterBarUi(items.length);
  if (!items.length) {
    dom.newsEmpty.hidden = false;
    dom.newsEmpty.textContent = resolveNewsEmptyMessage(filterVal, q, scopedItems.length);
  } else {
    dom.newsEmpty.hidden = true;
    const newsRows: HTMLLIElement[] = [];
    items.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'news-item';
      const itemKey = uniqueNewsKey(item);
      const isRead = !!(itemKey && popupState.newsReadMap[itemKey]);
      const isNew = !!(itemKey && popupState.newsNewKeys[itemKey] && !isRead);
      if (isRead) {
        li.classList.add('is-read');
      }

      const link = document.createElement('a');
      link.className = 'news-item-link';
      applySafeExternalLink(link, normalizeExternalHttpUrl(item.link));
      const onOpened = (): void => {
        markNewsItemRead(item);
        li.classList.add('is-read');
        li.querySelector('.news-item-badge-new')?.remove();
      };
      link.addEventListener('click', onOpened);
      link.addEventListener('auxclick', (e) => {
        if (e.button === 1) {
          onOpened();
        }
      });

      const category = resolveItemCategory(item);
      const topline = document.createElement('span');
      topline.className = 'news-item-topline';
      const dateText = formatNewsDateShort(item.pubDate);
      if (dateText) {
        const date = document.createElement('span');
        date.className = 'news-item-date';
        date.textContent = formatNewsDateRelative(item.pubDate) || dateText;
        date.title = formatNewsDate(item.pubDate);
        topline.appendChild(date);
      }
      if (category) {
        const label = document.createElement('span');
        label.className = 'news-item-category';
        label.textContent = newsSourceCategoryLabel(category);
        topline.appendChild(label);
      }

      const tags = document.createElement('span');
      tags.className = 'news-item-tags';
      const source = document.createElement('span');
      const sourceName = item.source.trim();
      source.className = 'news-item-source';
      source.style.setProperty('--news-tag-h', String(newsSourceTagHue(sourceName)));
      source.textContent = sourceName;
      tags.appendChild(source);
      if (isNew) {
        const badge = document.createElement('span');
        badge.className = 'news-item-badge-new';
        badge.textContent = t('newsBadgeNew');
        tags.appendChild(badge);
      }

      const title = document.createElement('span');
      title.className = 'news-item-title';
      title.textContent = item.title;

      link.appendChild(topline);
      link.appendChild(title);

      const summaryText = (item.summary || '').trim();
      if (summaryText) {
        const summary = document.createElement('span');
        summary.className = 'news-item-summary';
        summary.textContent = summaryText;
        link.appendChild(summary);
      }
      link.appendChild(tags);

      li.appendChild(link);
      newsRows.push(li);
    });
    appendFragment(dom.newsList, newsRows);
    onNewsRendered(newsRows.map((row, i) => ({ row, text: newsText(items[i]!) })), scopedItems.map(newsText));
  }
  if (payload?.fetchedAt) {
    dom.newsUpdatedAt.textContent = t('newsUpdatedAt', {
      time: formatNewsDate(payload.fetchedAt),
    });
  } else {
    dom.newsUpdatedAt.textContent = '';
  }
  if (payload?.stale) {
    setNewsStatus(t('newsUsingCache'), false);
  } else if (payload?.failedSources?.length) {
    const names = payload.failedSources;
    setNewsStatus(
      t('newsSourcesFailed', {
        n: names.length,
        names: names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3}` : ''),
      }),
      false,
    );
  } else if (payload?.warning) {
    setNewsStatus(t('newsErrorLoad'), false);
  } else {
    setNewsStatus('', false);
  }
  if (dom.newsStatus) dom.newsStatus.title = payload?.warning ?? '';
}

/** Slow sources can take a long time to answer; the saved list is readable meanwhile. */
async function showCachedNews(): Promise<boolean> {
  const data = await storageGet([STORAGE_KEYS.newsCache, STORAGE_KEYS.newsFetchedAt]);
  const raw = data[STORAGE_KEYS.newsCache];
  const items = (Array.isArray(raw) ? raw : []).flatMap((item) => parseFeedItem(item) ?? []);
  if (!items.length) {
    return false;
  }
  await trackNewsVisit(items);
  renderNews({ ok: true, items, cached: true, fetchedAt: Number(data[STORAGE_KEYS.newsFetchedAt]) || 0 });
  return true;
}

/** Background'dan haber feed'ini çeker; son ziyaretten beri gelenler "Yeni" rozeti alır. */
export async function loadNews(forceRefresh: boolean, autoRefresh = false): Promise<void> {
  if (popupState.newsLoading) {
    return;
  }
  popupState.newsLoading = true;
  if (dom.btnNewsRefresh) {
    dom.btnNewsRefresh.disabled = true;
    dom.btnNewsRefresh.setAttribute('aria-busy', 'true');
  }
  setNewsStatus(t('newsLoading'), false);
  try {
    if (!popupState.lastNewsPayload && (await showCachedNews())) {
      setNewsStatus(t('newsLoading'), false);
    }
    const res = await sendToBackground<FeedPayload>(
      forceRefresh ? 'REFRESH_NEWS' : 'GET_NEWS',
      forceRefresh && autoRefresh ? { autoRefresh: true } : undefined,
    );
    if (!res?.ok) {
      setNewsStatus(t('newsErrorLoad'), true);
      return;
    }
    await trackNewsVisit(res.items ?? []).catch((err) => logPopupError('popup:newsSeen', err));
    renderNews(res);
    popupState.lastNewsFetchAt = Date.now();
  } catch (err) {
    logPopupError('popup:newsLoad', err);
    setNewsStatus(t('newsErrorLoad'), true);
  } finally {
    popupState.newsLoading = false;
    if (dom.btnNewsRefresh) {
      dom.btnNewsRefresh.disabled = false;
      dom.btnNewsRefresh.removeAttribute('aria-busy');
    }
  }
}
