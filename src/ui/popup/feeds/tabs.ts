// Haber/tarama sekmeleri arasında geçiş.

import { storageSet } from '@/shared/storage-gateway';

import { dom, POPUP_ACTIVE_TAB_KEY, popupState } from '@/ui/popup/state';

import { loadNews, loadNewsSourceFilterPrefs } from './news';
import { syncNewsSearchExpanded } from './news-search-ui';

/** Kayıtlı sekme değerini scan|news'e indirger (eski usom → news). */
export function normalizePopupActiveTab(raw: unknown): 'scan' | 'news' {
  if (raw === 'news' || raw === 'usom') {
    return 'news';
  }
  return 'scan';
}

/** Tarama/haber sekmesini değiştirir; maskot animasyonu ve ilgili feed yüklemesini tetikler. */
export function setActiveTab(nextTab: string, persist = true): void {
  const prevTab = popupState.activeTab;
  const next = normalizePopupActiveTab(nextTab);
  popupState.activeTab = next;
  if (dom.characterSprite) {
    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (popupState.characterTurnTimer) {
      window.clearTimeout(popupState.characterTurnTimer);
      popupState.characterTurnTimer = null;
    }
    if (popupState.characterPauseTimer) {
      window.clearTimeout(popupState.characterPauseTimer);
      popupState.characterPauseTimer = null;
    }
    dom.characterSprite.classList.remove('is-turning');
    dom.characterSprite.classList.remove('face-down', 'face-right', 'face-up', 'face-left');
    if (reduceMotion) {
      dom.characterSprite.classList.add('face-down');
    } else {
      const tabOrder = { scan: 0, news: 1 };
      let turnFace = 'face-down';
      if (tabOrder[next] > tabOrder[prevTab]) {
        turnFace = 'face-right';
      } else if (tabOrder[next] < tabOrder[prevTab]) {
        turnFace = 'face-left';
      }
      dom.characterSprite.classList.add('is-turning');
      dom.characterSprite.classList.add('is-paused');
      popupState.characterPauseTimer = window.setTimeout(() => {
        dom.characterSprite?.classList.remove('is-paused');
        dom.characterSprite?.classList.remove('face-down', 'face-right', 'face-up', 'face-left');
        dom.characterSprite?.classList.add(turnFace);
        popupState.characterTurnTimer = window.setTimeout(() => {
          dom.characterSprite?.classList.remove('face-down', 'face-right', 'face-up', 'face-left');
          dom.characterSprite?.classList.add('face-down');
          dom.characterSprite?.classList.remove('is-turning');
          popupState.characterTurnTimer = null;
        }, 260);
        popupState.characterPauseTimer = null;
      }, 110);
    }
  }
  if (dom.tabScan) {
    dom.tabScan.classList.toggle('is-active', popupState.activeTab === 'scan');
    dom.tabScan.setAttribute('aria-pressed', popupState.activeTab === 'scan' ? 'true' : 'false');
  }
  if (dom.tabNews) {
    dom.tabNews.classList.toggle('is-active', popupState.activeTab === 'news');
    dom.tabNews.setAttribute('aria-pressed', popupState.activeTab === 'news' ? 'true' : 'false');
  }
  if (dom.panelScan) {
    dom.panelScan.hidden = popupState.activeTab !== 'scan';
  }
  if (dom.panelNews) {
    dom.panelNews.hidden = popupState.activeTab !== 'news';
  }
  if (popupState.activeTab === 'news') {
    syncNewsSearchExpanded();
    void loadNewsSourceFilterPrefs().then(() => loadNews(false));
  }
  if (persist) {
    void storageSet({ [POPUP_ACTIVE_TAB_KEY]: popupState.activeTab });
  }
}
