// Siber haber feed'i — kaynak filtresi, arama ve okundu durumu.

import { t } from '@/i18n';

import { storageSet } from '@/shared/storage-gateway';

import { dom, NEWS_READ_MAP_KEY, popupState, type FeedPayload } from '@/ui/popup/state';

import {
  appendFragment,
  applySafeExternalLink,
  clearElement,
  sendToBackground,
} from '@/ui/popup/ui-helpers';

import { formatNewsDate, normalizeExternalHttpUrl, setNewsStatus } from './shared';
import { syncNewsSourceFilterUi } from './news-search-ui';

const NEWS_SOURCE_CLASS_BY_NAME: Record<string, string> = {
  BleepingComputer: 'bleepingcomputer',
  CyberScoop: 'cyberscoop',
  'Krebs on Security': 'krebs-on-security',
  'The Hacker News': 'the-hacker-news',
  SecurityWeek: 'securityweek',
};
/** Haber kaynağı adına göre CSS sınıf adı üretir. */
function newsSourceClassName(source: string): string {
  const name = String(source || '').trim();
  const slug = NEWS_SOURCE_CLASS_BY_NAME[name] || 'news';
  return `news-item-source news-item-source--${slug}`;
}
/** Haber kaydını okundu/yeni rozeti için benzersiz anahtarla tanımlar. */
function newsItemKey(item: Record<string, unknown>): string {
  const link = item?.link ? String(item.link).trim() : '';
  const title = item?.title ? String(item.title).trim() : '';
  return (link || title).slice(0, 1200);
}
/** Okunmuş haber anahtarlarını storage'a yazar. */
function saveNewsReadMap(): void {
  void storageSet({ [NEWS_READ_MAP_KEY]: popupState.newsReadMap });
}
let cachedNewsSourceKeys = '';

/** Feed maddelerinden benzersiz kaynak adlarını sıralı döndürür. */
function collectNewsSourceNames(allItems: Array<Record<string, unknown>>): string[] {
  const seen: Record<string, boolean> = {};
  allItems.forEach((item) => {
    const src = String(item?.source ?? '').trim();
    if (src) {
      seen[src] = true;
    }
  });
  return Object.keys(seen).sort();
}

/** Kaynak select option'larını yalnızca kaynak kümesi değişince yeniden kurar. */
function syncNewsSourceFilterOptions(allItems: Array<Record<string, unknown>>): void {
  if (!dom.newsSourceFilter) {
    return;
  }
  const sources = collectNewsSourceNames(allItems);
  const signature = sources.join('\0');
  const current = dom.newsSourceFilter.value || popupState.newsSourceValue || 'all';

  if (signature !== cachedNewsSourceKeys) {
    cachedNewsSourceKeys = signature;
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
function markNewsItemRead(item: Record<string, unknown>): void {
  const key = newsItemKey(item);
  if (!key || popupState.newsReadMap[key]) {
    return;
  }
  popupState.newsReadMap[key] = true;
  if (popupState.newsNewKeys[key]) {
    delete popupState.newsNewKeys[key];
  }
  saveNewsReadMap();
}
/** Siber haber listesini kaynak filtresi, arama ve okundu/yeni durumuyla çizer. */
export function renderNews(payload: FeedPayload | null): void {
  if (!dom.newsList || !dom.newsEmpty || !dom.newsUpdatedAt) {
    return;
  }
  popupState.lastNewsPayload = payload;
  const allItems = (payload && Array.isArray(payload.items) ? payload.items : []) as Array<
    Record<string, unknown>
  >;
  syncNewsSourceFilterOptions(allItems);
  const filterVal = dom.newsSourceFilter ? dom.newsSourceFilter.value : 'all';
  const searched = (allItems as Array<Record<string, unknown>>).filter(
    (item) => filterVal === 'all' || String(item.source || '') === filterVal,
  );
  const q = popupState.newsSearchValue.trim().toLowerCase();
  const searchFiltered = searched.filter((item) => {
    if (!q) {
      return true;
    }
    return String(item.title || '')
      .toLowerCase()
      .includes(q);
  });
  const items = searchFiltered.slice().sort((a, b) => {
    const ta = Date.parse(String(a.pubDate || '')) || 0;
    const tb = Date.parse(String(b.pubDate || '')) || 0;
    return tb - ta;
  });
  clearElement(dom.newsList);
  if (!items.length) {
    dom.newsEmpty.hidden = false;
  } else {
    dom.newsEmpty.hidden = true;
    const newsRows: HTMLLIElement[] = [];
    items.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'news-item';
      const itemKey = newsItemKey(item);
      const isRead = !!(itemKey && popupState.newsReadMap[itemKey]);
      const isNew = !!(itemKey && popupState.newsNewKeys[itemKey] && !isRead);
      if (isRead) {
        li.classList.add('is-read');
      }
      const link = document.createElement('a');
      link.className = 'news-item-link';
      applySafeExternalLink(link, normalizeExternalHttpUrl(String(item.link || '')));
      link.textContent = String(item.title || '');
      link.addEventListener('click', () => {
        markNewsItemRead(item);
        li.classList.add('is-read');
        li.querySelector('.news-item-badge-new')?.remove();
      });
      const meta = document.createElement('span');
      meta.className = 'news-item-meta';
      const date = document.createElement('span');
      date.className = 'news-item-date';
      date.textContent = formatNewsDate(item.pubDate || '');
      const source = document.createElement('span');
      const sourceName = String(item.source || '').trim();
      source.className = newsSourceClassName(sourceName);
      source.textContent = sourceName;
      if (isNew) {
        const badge = document.createElement('span');
        badge.className = 'news-item-badge-new';
        badge.textContent = t('newsBadgeNew');
        meta.appendChild(badge);
      }
      meta.appendChild(date);
      meta.appendChild(source);
      li.appendChild(link);
      li.appendChild(meta);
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
  if (payload?.warning && (payload.cached || payload.stale)) {
    setNewsStatus(t('newsUsingCache'), false);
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
  }
  setNewsStatus(t('newsLoading'), false);
  try {
    const res = await sendToBackground<Record<string, unknown>>(
      forceRefresh ? 'REFRESH_NEWS' : 'GET_NEWS',
      forceRefresh && autoRefresh ? { autoRefresh: true } : undefined,
    );
    if (!res?.ok) {
      setNewsStatus(t('newsErrorLoad'), true);
      return;
    }
    if (
      popupState.lastNewsPayload &&
      Array.isArray(popupState.lastNewsPayload.items) &&
      Array.isArray(res.items)
    ) {
      const prevKeys: Record<string, boolean> = {};
      (popupState.lastNewsPayload.items as Array<Record<string, unknown>>).forEach((item) => {
        const key = newsItemKey(item);
        if (key) {
          prevKeys[key] = true;
        }
      });
      Object.keys(popupState.newsNewKeys).forEach((k) => delete popupState.newsNewKeys[k]);
      (res.items as Array<Record<string, unknown>>).forEach((item) => {
        const key = newsItemKey(item);
        if (key && !prevKeys[key]) {
          popupState.newsNewKeys[key] = true;
        }
      });
    }
    renderNews(res);
    popupState.lastNewsFetchAt = Date.now();
  } catch {
    setNewsStatus(t('newsErrorLoad'), true);
  } finally {
    popupState.newsLoading = false;
    if (dom.btnNewsRefresh) {
      dom.btnNewsRefresh.disabled = false;
    }
  }
}
