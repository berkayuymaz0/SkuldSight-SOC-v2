// Options sayfası — ana ve entegrasyon alt sekmeleri.

import { isAbusechSourceId } from '@/shared/integrations/abusech';
import { isKeylessSourceId, KEYLESS_TAB_ID } from '@/shared/integrations/keyless';
import { optionsIntegrationTabIds } from './integrations/enabled';
import { storageGet, storageSet } from '@/shared/storage-gateway';
import {
  OPTIONS_ACTIVE_TAB_KEY,
  OPTIONS_INTEGRATION_TAB_KEY,
} from '@/shared/storage-keys';

import { confirmDiscardUnsavedChanges } from './form-dirty';
import { updateIntegrationTabBadge } from './integration-status';

export type OptionsTabId = 'analytics' | 'integrations' | 'general' | 'copy-summary' | 'siem' | 'page-badges' | 'news-sources' | 'notes' | 'data';
/** Catalog optionsTabId — DOM paneli olanlar runtime'da doğrulanır. */
export type IntegrationTabId = string;

export { OPTIONS_ACTIVE_TAB_KEY, OPTIONS_INTEGRATION_TAB_KEY };

const VALID_TABS: OptionsTabId[] = [
  'analytics',
  'integrations',
  'general',
  'copy-summary',
  'siem',
  'page-badges',
  'news-sources',
  'notes',
  'data',
];

function validIntegrationTabs(): IntegrationTabId[] {
  return optionsIntegrationTabIds();
}

let activeTab: OptionsTabId = 'analytics';
let activeIntegrationTab: IntegrationTabId = 'vt';

type OptionsTabChangeListener = (tab: OptionsTabId) => void;
const tabChangeListeners: OptionsTabChangeListener[] = [];

/** Subscribe to main options tab changes (e.g. lazy-mount analytics dashboard). */
export function onOptionsTabChange(listener: OptionsTabChangeListener): () => void {
  tabChangeListeners.push(listener);
  return () => {
    const idx = tabChangeListeners.indexOf(listener);
    if (idx >= 0) tabChangeListeners.splice(idx, 1);
  };
}

function normalizeTabId(value: unknown): OptionsTabId {
  return VALID_TABS.includes(value as OptionsTabId) ? (value as OptionsTabId) : 'analytics';
}

function normalizeIntegrationTabId(value: unknown): IntegrationTabId {
  const valid = validIntegrationTabs();
  if (typeof value === 'string' && isAbusechSourceId(value) && valid.includes('abusech')) return 'abusech';
  if (typeof value === 'string' && isKeylessSourceId(value) && valid.includes(KEYLESS_TAB_ID)) return KEYLESS_TAB_ID;
  return valid.includes(value as string) ? String(value) : (valid[0] ?? 'vt');
}

function tabButton(tabId: OptionsTabId): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>(`.options-tab[data-tab="${tabId}"]`);
}

function integrationTabButton(tabId: IntegrationTabId): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>(`.integration-tab[data-integration="${tabId}"]`);
}

function panelForTab(tabId: OptionsTabId): HTMLElement | null {
  return document.getElementById(`panel-${tabId}`);
}

function panelForIntegration(tabId: IntegrationTabId): HTMLElement | null {
  return document.getElementById(`panel-integration-${tabId}`);
}

/** Seçili düğmeyi işaretler; klavye sırasında yalnız seçili sekme durur (roving tabindex). */
function markTabButton(btn: HTMLButtonElement | null, isActive: boolean): void {
  if (!btn) {
    return;
  }
  btn.classList.toggle('is-active', isActive);
  btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
  btn.tabIndex = isActive ? 0 : -1;
  if (isActive) {
    // Dar ekranda yatay kayan şeritte seçili sekme görünür kalsın.
    btn.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }
}

/** Ok/Home/End tuşunun hedeflediği sekme; ilgisiz tuşta null. */
function tabForKey(key: string, current: HTMLButtonElement, tabs: HTMLButtonElement[]): HTMLButtonElement | null {
  const idx = tabs.indexOf(current);
  if (idx < 0) {
    return null;
  }
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return tabs[(idx + 1) % tabs.length] ?? null;
    case 'ArrowLeft':
    case 'ArrowUp':
      return tabs[(idx - 1 + tabs.length) % tabs.length] ?? null;
    case 'Home':
      return tabs[0] ?? null;
    case 'End':
      return tabs[tabs.length - 1] ?? null;
    default:
      return null;
  }
}

function bindTabKeyboard(
  nav: HTMLElement,
  selector: string,
  activate: (btn: HTMLButtonElement) => Promise<void>,
): void {
  nav.addEventListener('keydown', (e) => {
    const target = e.target;
    if (!(target instanceof HTMLButtonElement) || !target.matches(selector)) {
      return;
    }
    const next = tabForKey(e.key, target, Array.from(nav.querySelectorAll<HTMLButtonElement>(selector)));
    if (!next) {
      return;
    }
    e.preventDefault();
    // Kaydedilmemiş değişiklik uyarısı iptal edilirse odak seçili sekmede kalır.
    void activate(next).then(() => {
      if (next.getAttribute('aria-selected') === 'true') {
        next.focus();
      }
    });
  });
}

/** Geniş ekranda ana menü dikey, dar ekranda yatay şerittir. */
function bindNavOrientation(nav: HTMLElement): void {
  const wide = window.matchMedia?.('(min-width: 1200px)');
  if (!wide) {
    return;
  }
  const sync = (): void => {
    nav.setAttribute('aria-orientation', wide.matches ? 'vertical' : 'horizontal');
  };
  sync();
  wide.addEventListener('change', sync);
}

/** URL hash'inden sekme hedefini çözer. */
export function parseOptionsHash(hash: string): { tab: OptionsTabId; integration?: IntegrationTabId } | null {
  const raw = hash.replace(/^#/, '').trim();
  if (!raw) {
    return null;
  }
  const [head, sub] = raw.split('/');
  if (head === 'integrations') {
    return {
      tab: 'integrations',
      integration: normalizeIntegrationTabId(sub),
    };
  }
  if (VALID_TABS.includes(head as OptionsTabId)) {
    return { tab: head as OptionsTabId };
  }
  return null;
}

/** Aktif sekmeyi URL hash'ine yazar. */
export function syncOptionsHash(): void {
  const hash =
    activeTab === 'integrations' ? `integrations/${activeIntegrationTab}` : activeTab;
  const next = `#${hash}`;
  if (window.location.hash !== next) {
    history.replaceState(null, '', `${window.location.pathname}${window.location.search}${next}`);
  }
}

/** Hash ile sekme konumunu uygular (persist etmez). */
export function applyOptionsHash(hash?: string): void {
  const parsed = parseOptionsHash(hash ?? window.location.hash);
  if (!parsed) {
    return;
  }
  setActiveOptionsTab(parsed.tab, false);
  if (parsed.tab === 'integrations' && parsed.integration) {
    setActiveIntegrationTab(parsed.integration, false);
  }
}

/** Ana options sekmesini değiştirir. */
export function setActiveOptionsTab(nextTab: string, persist = true): void {
  const next = normalizeTabId(nextTab);
  const changed = next !== activeTab;
  activeTab = next;

  VALID_TABS.forEach((tabId) => {
    const btn = tabButton(tabId);
    const panel = panelForTab(tabId);
    const isActive = tabId === next;
    markTabButton(btn, isActive);
    if (panel) {
      panel.hidden = !isActive;
    }
  });

  if (persist) {
    void storageSet({ [OPTIONS_ACTIVE_TAB_KEY]: next });
    syncOptionsHash();
  }

  if (changed) {
    for (const listener of tabChangeListeners) {
      listener(next);
    }
  }
}

/** Entegrasyonlar sekmesi içinde VT / Abuse alt sekmesini değiştirir. */
export function setActiveIntegrationTab(nextTab: string, persist = true): void {
  const next = normalizeIntegrationTabId(nextTab);
  activeIntegrationTab = next;

  validIntegrationTabs().forEach((tabId) => {
    const btn = integrationTabButton(tabId);
    const panel = panelForIntegration(tabId);
    const isActive = tabId === next;
    markTabButton(btn, isActive);
    if (panel) {
      panel.hidden = !isActive;
    }
  });

  if (persist) {
    void storageSet({ [OPTIONS_INTEGRATION_TAB_KEY]: next });
    if (activeTab === 'integrations') {
      syncOptionsHash();
    }
  }
}

/** Kaydedilmemiş değişiklikleri sorarak ana sekme değiştirir. */
export async function trySetActiveOptionsTab(nextTab: string, persist = true): Promise<void> {
  const next = normalizeTabId(nextTab);
  if (next === activeTab) {
    return;
  }
  const ok = await confirmDiscardUnsavedChanges();
  if (!ok) {
    return;
  }
  setActiveOptionsTab(next, persist);
}

/** Kaydedilmemiş değişiklikleri sorarak alt sekme değiştirir. */
export async function trySetActiveIntegrationTab(nextTab: string, persist = true): Promise<void> {
  const next = normalizeIntegrationTabId(nextTab);
  if (next === activeIntegrationTab) {
    return;
  }
  const ok = await confirmDiscardUnsavedChanges();
  if (!ok) {
    return;
  }
  setActiveIntegrationTab(next, persist);
}

/** Sekme tıklama dinleyicilerini kaydeder. */
export function bindOptionsTabs(): void {
  const mainNav = document.querySelector<HTMLElement>('.options-tab-nav');
  mainNav?.querySelectorAll<HTMLButtonElement>('.options-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tabId = btn.dataset.tab;
      if (tabId) {
        void trySetActiveOptionsTab(tabId);
      }
    });
  });
  if (mainNav) {
    bindNavOrientation(mainNav);
    bindTabKeyboard(mainNav, '.options-tab', (btn) => trySetActiveOptionsTab(btn.dataset.tab ?? 'analytics'));
  }

  const integrationNav = document.querySelector<HTMLElement>('.integration-sub-nav');
  integrationNav?.querySelectorAll<HTMLButtonElement>('.integration-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tabId = btn.dataset.integration;
      if (tabId) {
        void trySetActiveIntegrationTab(tabId);
      }
    });
  });
  if (integrationNav) {
    bindTabKeyboard(integrationNav, '.integration-tab', (btn) =>
      trySetActiveIntegrationTab(btn.dataset.integration ?? 'vt'),
    );
  }

  window.addEventListener('hashchange', () => {
    applyOptionsHash();
  });

  updateIntegrationTabBadge();
}

/** Storage veya hash'ten sekme durumunu geri yükler. */
export async function restoreOptionsTabs(): Promise<void> {
  if (window.location.hash) {
    applyOptionsHash();
    return;
  }
  const data = await storageGet([OPTIONS_ACTIVE_TAB_KEY, OPTIONS_INTEGRATION_TAB_KEY]);
  setActiveIntegrationTab(normalizeIntegrationTabId(data[OPTIONS_INTEGRATION_TAB_KEY]), false);
  setActiveOptionsTab(normalizeTabId(data[OPTIONS_ACTIVE_TAB_KEY]), false);
  syncOptionsHash();
}

export function getActiveOptionsTab(): OptionsTabId {
  return activeTab;
}

export function getActiveIntegrationTab(): IntegrationTabId {
  return activeIntegrationTab;
}
