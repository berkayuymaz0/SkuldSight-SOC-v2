// Tarama, sayfa, haber ve Heimdal sekmeleri arasında geçiş.

import { storageSet } from '@/shared/storage-gateway';

import { dom, POPUP_ACTIVE_TAB_KEY, popupState } from '@/ui/popup/state';

import { endNewsVisit, loadNews, loadNewsSourceFilterPrefs } from './news';
import { syncNewsSearchExpanded } from './news-search-ui';

type PopupTab = typeof popupState.activeTab;

let onPageTabOpen: () => void = () => {};

/** Registered by the scan module, which already imports this one. */
export function setPageTabHandler(handler: () => void): void {
  onPageTabOpen = handler;
}

let onVulnTabOpen: () => void = () => {};

/** Registered at mount; the Heimdal tab itself imports from this folder. */
export function setVulnTabHandler(handler: () => void): void {
  onVulnTabOpen = handler;
}

/** Kayıtlı sekme değerini scan|page|news|vulns'a indirger (eski usom → news). */
export function normalizePopupActiveTab(raw: unknown): PopupTab {
  if (raw === 'page' || raw === 'vulns') {
    return raw;
  }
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
      const tabOrder = { scan: 0, page: 1, news: 2, vulns: 3 };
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
  for (const [tab, id] of [
    [dom.tabScan, 'scan'],
    [dom.tabPage, 'page'],
    [dom.tabNews, 'news'],
    [dom.tabVulns, 'vulns'],
  ] as const) {
    const active = next === id;
    tab?.classList.toggle('is-active', active);
    tab?.setAttribute('aria-selected', active ? 'true' : 'false');
    tab?.setAttribute('tabindex', active ? '0' : '-1');
  }
  if (dom.panelScan) {
    dom.panelScan.hidden = popupState.activeTab !== 'scan';
  }
  if (dom.panelPage) {
    dom.panelPage.hidden = popupState.activeTab !== 'page';
  }
  if (dom.panelNews) {
    dom.panelNews.hidden = popupState.activeTab !== 'news';
  }
  if (dom.panelVulns) {
    dom.panelVulns.hidden = popupState.activeTab !== 'vulns';
  }
  if (popupState.activeTab === 'news') {
    syncNewsSearchExpanded();
    void loadNewsSourceFilterPrefs().then(() => loadNews(false));
  } else {
    endNewsVisit();
  }
  if (popupState.activeTab === 'page') {
    onPageTabOpen();
  }
  if (popupState.activeTab === 'vulns') {
    onVulnTabOpen();
  }
  if (persist) {
    void storageSet({ [POPUP_ACTIVE_TAB_KEY]: popupState.activeTab });
  }
}
