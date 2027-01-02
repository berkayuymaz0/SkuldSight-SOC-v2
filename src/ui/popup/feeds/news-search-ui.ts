// Haber sekmesi — büyüteç ve kaynak filtresi daraltılabilir araç çubuğu.

import { dom, popupState } from '@/ui/popup/state';

import { renderNews } from './news';

/** Debounce news list re-render while typing in the search box. */
export const NEWS_SEARCH_DEBOUNCE_MS = 150;

function isNewsSearchExpanded(): boolean {
  return dom.newsSearchWrap?.classList.contains('is-expanded') ?? false;
}

function isNewsSourceExpanded(): boolean {
  return dom.newsSourceWrap?.classList.contains('is-expanded') ?? false;
}

/** Odak news toolbar içinde mi (kardeş düğmelere geçişte collapse engellenir). */
function isFocusInNewsToolbar(active: Element | null): boolean {
  return !!(active && dom.newsActions?.contains(active));
}

/** Collapsed toolbar alanlarını tab sırasından çıkarır. */
function syncNewsToolbarA11y(): void {
  const searchExpanded = isNewsSearchExpanded();
  if (dom.newsSearch) {
    if (searchExpanded) {
      dom.newsSearch.removeAttribute('tabindex');
      dom.newsSearch.removeAttribute('aria-hidden');
    } else {
      dom.newsSearch.setAttribute('tabindex', '-1');
      dom.newsSearch.setAttribute('aria-hidden', 'true');
    }
  }
  const sourceIconMode = dom.newsActions?.classList.contains('is-search-expanded') ?? false;
  if (dom.newsSourceFilter) {
    const tabbable = !sourceIconMode || isNewsSourceExpanded();
    if (tabbable) {
      dom.newsSourceFilter.removeAttribute('tabindex');
      dom.newsSourceFilter.removeAttribute('aria-hidden');
    } else {
      dom.newsSourceFilter.setAttribute('tabindex', '-1');
      dom.newsSourceFilter.setAttribute('aria-hidden', 'true');
    }
  }
}

/** Kaynak filtresi ikonunun aktif/genişletilmiş durumunu günceller. */
export function syncNewsSourceFilterUi(): void {
  const val = dom.newsSourceFilter?.value || popupState.newsSourceValue || 'all';
  dom.btnNewsSourceFilter?.classList.toggle('is-active', val !== 'all');
  dom.btnNewsSourceFilter?.setAttribute('aria-expanded', isNewsSourceExpanded() ? 'true' : 'false');
}

/** Arama genişlediğinde kaynak filtresini ikon moduna alır. */
function syncNewsToolbarLayout(): void {
  const searchExpanded = isNewsSearchExpanded();
  dom.newsActions?.classList.toggle('is-search-expanded', searchExpanded);
  if (searchExpanded) {
    collapseNewsSourceFilter();
  }
  syncNewsSourceFilterUi();
  syncNewsToolbarA11y();
}

function expandNewsSourceFilter(focus = true): void {
  if (!dom.newsSourceWrap || !dom.btnNewsSourceFilter) {
    return;
  }
  dom.newsSourceWrap.classList.add('is-expanded');
  dom.btnNewsSourceFilter.setAttribute('aria-expanded', 'true');
  syncNewsToolbarA11y();
  if (focus) {
    dom.newsSourceFilter?.focus();
  }
}

function collapseNewsSourceFilter(): void {
  if (!dom.newsSourceWrap || !dom.btnNewsSourceFilter) {
    return;
  }
  dom.newsSourceWrap.classList.remove('is-expanded');
  dom.btnNewsSourceFilter.setAttribute('aria-expanded', 'false');
  syncNewsToolbarA11y();
}

function openNewsSourcePicker(): void {
  const select = dom.newsSourceFilter;
  if (!select) {
    return;
  }
  if (typeof select.showPicker === 'function') {
    try {
      select.showPicker();
      return;
    } catch {
      /* fall through to inline expand */
    }
  }
  expandNewsSourceFilter(true);
}

/** Arama kutusunu genişletir; isteğe bağlı odak verir. */
export function expandNewsSearch(focus = true): void {
  if (!dom.newsSearchWrap || !dom.btnNewsSearch) {
    return;
  }
  dom.newsSearchWrap.classList.add('is-expanded');
  dom.btnNewsSearch.setAttribute('aria-expanded', 'true');
  syncNewsToolbarLayout();
  if (focus) {
    dom.newsSearch?.focus();
  }
}

/** Arama metni boşsa kutuyu daraltır. */
export function collapseNewsSearchIfEmpty(): void {
  if (popupState.newsSearchValue.trim()) {
    return;
  }
  if (!dom.newsSearchWrap || !dom.btnNewsSearch) {
    return;
  }
  dom.newsSearchWrap.classList.remove('is-expanded');
  dom.btnNewsSearch.setAttribute('aria-expanded', 'false');
  syncNewsToolbarLayout();
}

/** Aktif arama metnine göre genişletilmiş görünümü senkronize eder. */
export function syncNewsSearchExpanded(): void {
  if (popupState.newsSearchValue.trim()) {
    expandNewsSearch(false);
    return;
  }
  syncNewsToolbarLayout();
}

/** Büyüteç, kaynak filtresi ve klavye olaylarını bağlar. */
export function wireNewsSearch(): void {
  syncNewsSearchExpanded();
  if (dom.newsSearch && popupState.newsSearchValue) {
    dom.newsSearch.value = popupState.newsSearchValue;
  }

  dom.btnNewsSearch?.addEventListener('click', () => {
    if (isNewsSearchExpanded()) {
      dom.newsSearch?.focus();
      return;
    }
    expandNewsSearch(true);
  });

  dom.btnNewsSourceFilter?.addEventListener('click', () => {
    if (!dom.newsActions?.classList.contains('is-search-expanded')) {
      dom.newsSourceFilter?.focus();
      return;
    }
    if (isNewsSourceExpanded()) {
      dom.newsSourceFilter?.focus();
      return;
    }
    openNewsSourcePicker();
  });

  dom.newsSourceFilter?.addEventListener('change', () => {
    popupState.newsSourceValue = dom.newsSourceFilter?.value || 'all';
    syncNewsSourceFilterUi();
    if (dom.newsActions?.classList.contains('is-search-expanded')) {
      collapseNewsSourceFilter();
    }
    if (popupState.lastNewsPayload) {
      renderNews(popupState.lastNewsPayload);
    }
  });

  dom.newsSourceFilter?.addEventListener('blur', () => {
    window.setTimeout(() => {
      if (isFocusInNewsToolbar(document.activeElement)) {
        return;
      }
      collapseNewsSourceFilter();
    }, 120);
  });

  let newsSearchDebounce: number | null = null;
  dom.newsSearch?.addEventListener('input', () => {
    popupState.newsSearchValue = String(dom.newsSearch?.value || '');
    if (newsSearchDebounce !== null) {
      window.clearTimeout(newsSearchDebounce);
    }
    newsSearchDebounce = window.setTimeout(() => {
      newsSearchDebounce = null;
      if (popupState.lastNewsPayload) {
        renderNews(popupState.lastNewsPayload);
      }
    }, NEWS_SEARCH_DEBOUNCE_MS);
  });

  dom.newsSearch?.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') {
      return;
    }
    e.preventDefault();
    popupState.newsSearchValue = '';
    if (dom.newsSearch) {
      dom.newsSearch.value = '';
    }
    if (popupState.lastNewsPayload) {
      renderNews(popupState.lastNewsPayload);
    }
    collapseNewsSearchIfEmpty();
    dom.btnNewsSearch?.focus();
  });

  dom.newsSearch?.addEventListener('blur', () => {
    window.setTimeout(() => {
      if (isFocusInNewsToolbar(document.activeElement)) {
        return;
      }
      collapseNewsSearchIfEmpty();
    }, 120);
  });
}
