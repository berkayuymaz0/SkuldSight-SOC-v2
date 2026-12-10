// Siber haber feed'i — kaynak/kategori filtresi, arama ve okundu durumu.

import { t } from '@/i18n';
import { newsSourceCategoryLabel } from '@/i18n/news-category';

import type { FeedItem } from '@/core/schemas/feeds';
import { uniqueNewsKey, type NewsKeyInput } from '@/shared/news-key';
import { STORAGE_KEYS } from '@/shared/core';
import {
  defaultNewsSourcePrefs,
  getCatalogSourceByName,
  resolveActiveNewsSourceNames,
  sanitizeNewsSourcePrefs,
  type NewsSourceCategory,
} from '@/shared/news-sources';
import { storageGet, storageSet } from '@/shared/storage-gateway';

import { logPopupError } from '@/ui/popup/helpers/safe-log';
import { dom, NEWS_READ_MAP_KEY, popupState, type FeedPayload } from '@/ui/popup/state';

import {
  appendFragment,
  applySafeExternalLink,
  clearElement,
  sendToBackground,
} from '@/ui/popup/helpers';

import { formatNewsDate, formatNewsDateShort, normalizeExternalHttpUrl, setNewsStatus } from './shared';
import { collapseNewsSearchIfEmpty, syncNewsSourceFilterUi } from './news-search-ui';
import { applyNewsSourceTagStyle } from './news-tag-style';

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
  popupState.newsReadMap = pruneNewsReadMap(popupState.newsReadMap);
  const snapshot = { ...popupState.newsReadMap };
  newsReadMapWriteChain = newsReadMapWriteChain
    .catch((err) => {
      logPopupError('popup:newsReadMapWrite', err);
    })
    .then(() => storageSet({ [NEWS_READ_MAP_KEY]: snapshot }));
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
  });
  if (dom.newsEventCount) {
    dom.newsEventCount.textContent = t('newsEventCount', { count: String(eventCount) });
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
    if (filterVal !== 'all' && item.source !== filterVal) {
      return false;
    }
    if (categoryVal !== 'all' && resolveItemCategory(item) !== categoryVal) {
      return false;
    }
    return true;
  });
  const q = popupState.newsSearchValue.trim().toLowerCase();
  const items = searched.filter((item) => {
    if (!q) {
      return true;
    }
    const title = item.title.toLowerCase();
    const summary = (item.summary || '').toLowerCase();
    return title.includes(q) || summary.includes(q);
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
      link.addEventListener('click', () => {
        markNewsItemRead(item);
        li.classList.add('is-read');
        li.querySelector('.news-item-badge-new')?.remove();
      });

      const category = resolveItemCategory(item);
      const topline = document.createElement('span');
      topline.className = 'news-item-topline';
      const date = document.createElement('span');
      date.className = 'news-item-date';
      date.textContent = formatNewsDateShort(item.pubDate);
      topline.appendChild(date);
      if (category) {
        const sep = document.createElement('span');
        sep.className = 'news-item-topline-sep';
        sep.setAttribute('aria-hidden', 'true');
        sep.textContent = '·';
        const catEl = document.createElement('span');
        catEl.className = 'news-item-topline-category';
        catEl.textContent = newsSourceCategoryLabel(category);
        topline.appendChild(sep);
        topline.appendChild(catEl);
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

      const tags = document.createElement('span');
      tags.className = 'news-item-tags';
      if (isNew) {
        const badge = document.createElement('span');
        badge.className = 'news-item-badge-new';
        badge.textContent = t('newsBadgeNew');
        tags.appendChild(badge);
      }
      const source = document.createElement('span');
      const sourceName = item.source.trim();
      applyNewsSourceTagStyle(source, sourceName);
      source.textContent = sourceName;
      tags.appendChild(source);

      li.appendChild(link);
      li.appendChild(tags);
      newsRows.push(li);
    });
    appendFragment(dom.newsList, newsRows);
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
  } else if (payload?.warning) {
    setNewsStatus(payload.warning, false);
  } else {
    setNewsStatus('', false);
  }
}

/** Background'dan haber feed'ini çeker; yeni gelen maddeleri yeni rozetiyle işaretler. */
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
    const res = await sendToBackground<FeedPayload>(
      forceRefresh ? 'REFRESH_NEWS' : 'GET_NEWS',
      forceRefresh && autoRefresh ? { autoRefresh: true } : undefined,
    );
    if (!res?.ok) {
      setNewsStatus(t('newsErrorLoad'), true);
      return;
    }
    if (popupState.lastNewsPayload && Array.isArray(res.items)) {
      const prevKeys: Record<string, boolean> = {};
      popupState.lastNewsPayload.items.forEach((item) => {
        const key = uniqueNewsKey(item);
        if (key) {
          prevKeys[key] = true;
        }
      });
      Object.keys(popupState.newsNewKeys).forEach((k) => delete popupState.newsNewKeys[k]);
      res.items.forEach((item) => {
        const key = uniqueNewsKey(item);
        if (key && !prevKeys[key]) {
          popupState.newsNewKeys[key] = true;
        }
      });
    }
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
