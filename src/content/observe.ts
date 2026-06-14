// DOM mutation observer — dinamik sayfa içeriğinde yeni IoC'leri otomatik tarar ve badge ekler.

import {
  DOMAIN_BTN_ATTR,
  DOMAIN_SCAN_DEBOUNCE_MS,
  DOMAIN_TOKEN_ATTR,
  HASH_BTN_ATTR,
  HASH_TOKEN_ATTR,
  IP_BTN_ATTR,
  IP_TOKEN_ATTR,
  MAX_BADGES,
  MAX_MUTATION_ROOTS_PER_FLUSH,
  MAX_TEXT_NODES_PER_FLUSH,
  TOKEN_ATTR_BY_KIND,
  URL_BTN_ATTR,
  URL_TOKEN_ATTR,
  cs,
} from '@/content/state';
import { isCurrentPageBlacklisted } from '@/content/page-ioc';
import { clearDomainDecorations, hideDomainPanel } from '@/content/panel/index';
import {
  collectIocRanges,
  createBadgeForRange,
  shouldSkipTextNode,
} from '@/content/content-scan';

/** Tek bir metin düğümündeki IoC'leri span+badge ile sarmalayarak DOM'a yerleştirir. */
function decorateTextNodeWithIocs(textNode: Text): boolean {
  if (cs.badgeCount >= MAX_BADGES) {
    return false;
  }
  const original = String(textNode.nodeValue || '');
  const ranges = collectIocRanges(original);
  if (!ranges.length) {
    return false;
  }
  let lastIndex = 0;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < ranges.length; i++) {
    if (cs.badgeCount >= MAX_BADGES) {
      break;
    }
    const r = ranges[i]!;
    if (r.start > lastIndex) {
      frag.appendChild(document.createTextNode(original.slice(lastIndex, r.start)));
    }
    const displayText = r.display || original.slice(r.start, r.end);
    const tokenAttr = TOKEN_ATTR_BY_KIND[r.kind];
    const wrap = document.createElement('span');
    if (tokenAttr) {
      wrap.setAttribute(tokenAttr, '1');
    }
    wrap.style.whiteSpace = 'nowrap';
    wrap.appendChild(document.createTextNode(displayText));
    const btn = createBadgeForRange(r);
    if (btn) {
      wrap.appendChild(btn);
    }
    frag.appendChild(wrap);
    lastIndex = r.end;
  }
  if (lastIndex < original.length) {
    frag.appendChild(document.createTextNode(original.slice(lastIndex)));
  }
  textNode.parentNode?.replaceChild(frag, textNode);
  return true;
}

/** Metin düğümünün IoC içerme ihtimali var mı diye hızlı ön filtre uygular (tam tarama öncesi). */
function textNodeMayContainIoc(text: string): boolean {
  const s = String(text || '');
  return /https?:\/\/|hxxps?:\/\/|hxxp:\/\/|\b(?:\d{1,3}\.){3}\d{1,3}\b|(?:[a-z0-9-]+\.)+[a-z]{2,63}\b|[a-fA-F0-9]{32,64}|(?:[A-Fa-f0-9]{1,4}:){2,}|::[A-Fa-f0-9]/i.test(
    s,
  );
}

/** Verilen kök altındaki görünür metin düğümlerini tarayıp IoC badge'leri ekler. */
function processVisibleTextIocs(root: Node | null): void {
  const base =
    root && root.nodeType === Node.ELEMENT_NODE
      ? (root as Element)
      : document.body || document.documentElement;
  if (!base) {
    return;
  }
  const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    if (nodes.length >= MAX_TEXT_NODES_PER_FLUSH) {
      break;
    }
    const n = walker.currentNode;
    if (!(n instanceof Text) || shouldSkipTextNode(n)) {
      continue;
    }
    if (!textNodeMayContainIoc(n.nodeValue || '')) {
      continue;
    }
    nodes.push(n);
  }
  for (let i = 0; i < nodes.length; i++) {
    if (cs.badgeCount >= MAX_BADGES) {
      break;
    }
    decorateTextNodeWithIocs(nodes[i]!);
  }
}

/** Debounce sonrası biriken mutation köklerini işler; badge limiti aşılırsa kalanı sonraki tura bırakır. */
function flushPendingDomainScan(): void {
  cs.domainScanDebounceTimer = null;
  if (!cs.contentIocBadgesEnabled || isCurrentPageBlacklisted()) {
    cs.pendingMutationRoots.clear();
    return;
  }
  const docRoot = document.body || document.documentElement;
  if (!docRoot) {
    cs.pendingMutationRoots.clear();
    return;
  }
  if (cs.pendingMutationRoots.size === 0) {
    processVisibleTextIocs(docRoot);
    return;
  }
  const roots = Array.from(cs.pendingMutationRoots);
  cs.pendingMutationRoots.clear();
  const flushCount = Math.min(roots.length, MAX_MUTATION_ROOTS_PER_FLUSH);
  for (let i = 0; i < flushCount; i++) {
    if (cs.badgeCount >= MAX_BADGES) {
      break;
    }
    const el = roots[i];
    if (!el || el.nodeType !== Node.ELEMENT_NODE || !el.isConnected) {
      continue;
    }
    if (!docRoot.contains(el)) {
      continue;
    }
    processVisibleTextIocs(el);
  }
  if (roots.length > flushCount) {
    for (let i = flushCount; i < roots.length; i++) {
      cs.pendingMutationRoots.add(roots[i]!);
    }
    scheduleDomainScan();
  }
}

/** Zamanlanmış debounce ve idle callback taramalarını iptal eder. */
export function cancelScheduledDomainScan(): void {
  if (cs.domainScanDebounceTimer !== null) {
    window.clearTimeout(cs.domainScanDebounceTimer);
    cs.domainScanDebounceTimer = null;
  }
  if (cs.domainScanIdleId !== null && typeof cancelIdleCallback === 'function') {
    cancelIdleCallback(cs.domainScanIdleId);
    cs.domainScanIdleId = null;
  }
}

/** DOM değişikliklerinden sonra IoC taramasını idle callback veya timeout ile erteler. */
function scheduleDomainScan(): void {
  if (!cs.contentIocBadgesEnabled || isCurrentPageBlacklisted()) {
    return;
  }
  cancelScheduledDomainScan();
  const run = () => {
    cs.domainScanDebounceTimer = null;
    cs.domainScanIdleId = null;
    flushPendingDomainScan();
  };
  if (typeof requestIdleCallback === 'function') {
    cs.domainScanIdleId = window.requestIdleCallback(run, {
      timeout: DOMAIN_SCAN_DEBOUNCE_MS + 50,
    });
    return;
  }
  cs.domainScanDebounceTimer = window.setTimeout(run, DOMAIN_SCAN_DEBOUNCE_MS);
}

/** Düğümün uzantının kendi badge/sarmalayıcı dekorasyonu olup olmadığını kontrol eder (sonsuz döngüyü önler). */
function isOwnVtDecoration(node: Node): boolean {
  if (!(node instanceof Element) || !node.hasAttribute) {
    return false;
  }
  return (
    node.hasAttribute(DOMAIN_TOKEN_ATTR) ||
    node.hasAttribute(IP_TOKEN_ATTR) ||
    node.hasAttribute(URL_TOKEN_ATTR) ||
    node.hasAttribute(HASH_TOKEN_ATTR) ||
    node.hasAttribute(DOMAIN_BTN_ATTR) ||
    node.hasAttribute(IP_BTN_ATTR) ||
    node.hasAttribute(URL_BTN_ATTR) ||
    node.hasAttribute(HASH_BTN_ATTR)
  );
}

/** MutationObserver callback'i — değişen alt ağaçları pending listesine ekler ve taramayı planlar. */
function onMutationForDomains(mutations: MutationRecord[]): void {
  let dirty = false;
  for (let i = 0; i < mutations.length; i++) {
    const m = mutations[i]!;
    if (m.type === 'characterData') {
      const parent = m.target instanceof Text ? m.target.parentElement : null;
      if (parent) {
        cs.pendingMutationRoots.add(parent);
        dirty = true;
      }
      continue;
    }
    if (m.type !== 'childList' || !m.addedNodes || m.addedNodes.length === 0) {
      continue;
    }
    for (let j = 0; j < m.addedNodes.length; j++) {
      const node = m.addedNodes[j]!;
      if (node.nodeType === Node.ELEMENT_NODE) {
        if (isOwnVtDecoration(node)) {
          continue;
        }
        cs.pendingMutationRoots.add(node as Element);
        dirty = true;
      } else if (node.nodeType === Node.TEXT_NODE && node.parentElement) {
        if (isOwnVtDecoration(node.parentElement)) {
          continue;
        }
        cs.pendingMutationRoots.add(node.parentElement);
        dirty = true;
      }
    }
  }
  if (dirty) {
    scheduleDomainScan();
  }
}

/** MutationObserver'ı durdurur ve bekleyen tarama kuyruğunu temizler. */
export function stopDomainObserver(): void {
  cancelScheduledDomainScan();
  cs.pendingMutationRoots.clear();
  if (!cs.observer) {
    return;
  }
  cs.observer.disconnect();
  cs.observer = null;
}

/** Sayfadaki mevcut metni tarar ve DOM değişikliklerini dinlemeye başlar. */
export function startDomainObserver(): void {
  if (cs.observer || !cs.contentIocBadgesEnabled || isCurrentPageBlacklisted()) {
    return;
  }
  cs.pendingMutationRoots.clear();
  cancelScheduledDomainScan();
  const docRoot = document.body || document.documentElement;
  processVisibleTextIocs(docRoot);
  cs.observer = new MutationObserver(onMutationForDomains);
  cs.observer.observe(document.documentElement || document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
}

/** Badge ayarı veya kara liste değişince observer'ı başlatır ya da tüm dekorasyonları kaldırır. */
export function applyContentIocSettings(): void {
  if (!cs.contentIocBadgesEnabled || isCurrentPageBlacklisted()) {
    stopDomainObserver();
    clearDomainDecorations();
    return;
  }
  startDomainObserver();
}

/** Escape, scroll ve dış tıklama ile detay panelinin kapanmasını sağlayan global dinleyicileri kaydeder. */
export function registerContentUiListeners(): void {
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      hideDomainPanel();
    }
  });

  document.addEventListener(
    'scroll',
    () => {
      hideDomainPanel();
    },
    true,
  );

  document.addEventListener(
    'click',
    (e) => {
      if (!cs.domainPanel || cs.domainPanel.hidden) {
        return;
      }
      const t = e.target;
      if (!(t instanceof Element)) {
        return;
      }
      if (
        t.closest('[data-vt-domain-panel="1"]') ||
        t.closest(`[${DOMAIN_BTN_ATTR}="1"]`) ||
        t.closest(`[${IP_BTN_ATTR}="1"]`) ||
        t.closest(`[${URL_BTN_ATTR}="1"]`) ||
        t.closest(`[${HASH_BTN_ATTR}="1"]`)
      ) {
        return;
      }
      hideDomainPanel();
    },
    true,
  );
}
