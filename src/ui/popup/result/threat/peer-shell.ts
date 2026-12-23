// Dinamik peer ızgara shell — catalog + gruplama; HTML’e sabit peer kartı yok.
// Incremental mount: Phase B / reanalyze gövdeyi yıkmaz; seçim korunur.

import { t } from '@/i18n';
import { catalogEntriesForResultCards } from '@/shared/integrations/catalog';
import { shouldShowPeerCard } from '@/shared/scan/presentation';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';
import { peerHasRenderableData } from '@/shared/scan/peer-slot-read';
import { clearElement } from '@/ui/popup/helpers';
import { hydrateUiIcons } from '@/shared/ui-icons';
import { dom } from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';

import {
  classifyPeerForGrid,
  groupPeersForGrid,
  type PeerGridBucket,
  type PeerGridEntry,
} from './peer-grid-group';
import {
  clearPeerOpenPolicy,
  initPeerOpenPolicy,
  markUserOpenTouched,
  scanIocKey,
  syncPeerOpenPolicyIocKey,
} from './peer-open-policy';
import { clearPeerBodyRenderSignatures } from './cards';
import { getPeerCardRenderer, type PeerCardRenderer } from './peer-registry';
import { applySevClassList, normalizeUiThreatLevel } from './render-context-shared';
import { syncSelectedPeerReportLink } from '../peer-footer';

export { applyDominantPeerOpenPolicy } from './peer-open-policy';

type MountedPeerSlot = {
  id: string;
  cell: HTMLButtonElement;
  body: HTMLElement;
  nameEl: HTMLElement;
  summaryEl: HTMLElement;
  dotEl: HTMLElement;
  bucket: PeerGridBucket;
};

type ShellChrome = {
  primaryGrid: HTMLElement;
  cleanGroup: HTMLDetailsElement;
  cleanSummaryLabel: HTMLElement;
  cleanGrid: HTMLElement;
  detail: HTMLElement;
  detailTitle: HTMLElement;
  detailBodies: HTMLElement;
  detailActions: HTMLElement;
  detailRetry: HTMLElement;
  detailReport: HTMLElement;
};

const mounted = new Map<string, MountedPeerSlot>();

let selectedPeerId: string | null = null;
let chrome: ShellChrome | null = null;
let lastPayload: ScanResultPayload | null = null;

function buildGenericBody(body: HTMLElement, id: string): void {
  const root = document.createElement('div');
  root.className = 'result-peer-body-root';
  root.dataset.peerBodyRoot = id;
  body.replaceChildren(root);
}

function peerDisplayTitle(renderer: PeerCardRenderer): string {
  if (renderer.displayTitle) {
    return renderer.displayTitle();
  }
  return renderer.id;
}

function peerShellId(id: string): string {
  if (id === 'vt') return 'result-vt-details';
  if (id === 'abuse') return 'result-abuse-card';
  if (id === 'urlscan') return 'result-urlscan-card';
  if (id === 'usom') return 'result-usom-card';
  return `result-peer-${id}`;
}

function ensureChrome(host: HTMLElement): ShellChrome {
  if (chrome && chrome.primaryGrid.isConnected) {
    chrome.primaryGrid.setAttribute('aria-label', t('resultPeerSourcesAria'));
    chrome.cleanGrid.setAttribute('aria-label', t('resultPeerCleanGroupAria'));
    const close = chrome.detail.querySelector('.result-peer-detail-close');
    if (close) {
      close.textContent = t('resultPeerDetailClose');
      close.setAttribute('aria-label', t('resultPeerDetailClose'));
    }
    return chrome;
  }

  clearElement(host);
  host.classList.add('result-peer-slots--grid');

  const primaryGrid = document.createElement('div');
  primaryGrid.className = 'result-peer-grid';
  primaryGrid.id = 'result-peer-grid';
  primaryGrid.setAttribute('role', 'group');
  primaryGrid.setAttribute('aria-label', t('resultPeerSourcesAria'));

  const cleanGroup = document.createElement('details');
  cleanGroup.className = 'result-peer-clean-group';
  cleanGroup.id = 'result-peer-clean-group';
  cleanGroup.hidden = true;

  const cleanSummary = document.createElement('summary');
  cleanSummary.className = 'result-peer-clean-summary';
  const cleanSummaryLabel = document.createElement('span');
  cleanSummaryLabel.className = 'result-peer-clean-summary-label';
  cleanSummary.appendChild(cleanSummaryLabel);
  cleanGroup.appendChild(cleanSummary);

  const cleanGrid = document.createElement('div');
  cleanGrid.className = 'result-peer-grid result-peer-clean-grid';
  cleanGrid.setAttribute('role', 'group');
  cleanGrid.setAttribute('aria-label', t('resultPeerCleanGroupAria'));
  cleanGroup.appendChild(cleanGrid);

  const detail = document.createElement('div');
  detail.className = 'result-peer-detail';
  detail.id = 'result-peer-detail';
  detail.hidden = true;
  // Selection changes are announced via cell aria-pressed / aria-label — avoid noisy live region.

  const detailHead = document.createElement('div');
  detailHead.className = 'result-peer-detail-head';
  const detailTitle = document.createElement('p');
  detailTitle.className = 'result-peer-detail-title';
  detailTitle.id = 'result-peer-detail-title';
  const detailClose = document.createElement('button');
  detailClose.type = 'button';
  detailClose.className = 'result-peer-detail-close';
  detailClose.setAttribute('aria-label', t('resultPeerDetailClose'));
  detailClose.textContent = t('resultPeerDetailClose');
  detailClose.addEventListener('click', () => {
    closePeerDetail();
  });
  detail.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    closePeerDetail();
  });
  detailHead.appendChild(detailTitle);
  detailHead.appendChild(detailClose);

  const detailBodies = document.createElement('div');
  detailBodies.className = 'result-peer-detail-bodies';
  detailBodies.id = 'result-peer-detail-bodies';

  const detailActions = document.createElement('div');
  detailActions.className = 'result-peer-detail-actions';
  detailActions.id = 'result-peer-detail-actions';

  const detailRetry = document.createElement('div');
  detailRetry.className = 'result-peer-detail-retry';
  detailRetry.id = 'result-peer-detail-retry';
  detailRetry.hidden = true;

  const detailReport = document.createElement('div');
  detailReport.className = 'result-peer-detail-report';
  detailReport.id = 'result-peer-detail-report';
  detailReport.hidden = true;

  detailActions.appendChild(detailRetry);
  detailActions.appendChild(detailReport);

  detail.appendChild(detailHead);
  detail.appendChild(detailBodies);
  detail.appendChild(detailActions);

  host.appendChild(primaryGrid);
  host.appendChild(cleanGroup);
  host.appendChild(detail);

  chrome = {
    primaryGrid,
    cleanGroup,
    cleanSummaryLabel,
    cleanGrid,
    detail,
    detailTitle,
    detailBodies,
    detailActions,
    detailRetry,
    detailReport,
  };
  return chrome;
}

function createShell(renderer: PeerCardRenderer): MountedPeerSlot {
  const id = renderer.id;

  const cell = document.createElement('button');
  cell.type = 'button';
  cell.className = `result-peer-cell result-peer-cell--${id}`;
  cell.dataset.peerId = id;
  cell.id = `result-peer-cell-${id}`;

  const dot = document.createElement('span');
  dot.className = 'result-peer-cell-dot';
  dot.setAttribute('aria-hidden', 'true');

  const nameEl = document.createElement('span');
  nameEl.className = 'result-peer-cell-name';
  nameEl.textContent = renderer.shortId;

  const summaryEl = document.createElement('span');
  summaryEl.className = 'result-peer-cell-summary';
  // Avoid per-chip aria-live — many peers announce simultaneously on stream updates.

  cell.appendChild(dot);
  cell.appendChild(nameEl);
  cell.appendChild(summaryEl);
  cell.setAttribute('aria-controls', 'result-peer-detail');

  cell.addEventListener('click', () => {
    openPeerSlot(id);
  });

  const body = document.createElement('div');
  body.className = `result-peer-detail-body result-threat-card result-threat-card--${id}`;
  body.dataset.peerId = id;
  body.id = peerShellId(id);
  body.hidden = true;

  const bodyInner = document.createElement('div');
  bodyInner.className = 'result-threat-collapsible-body';
  if (renderer.buildBody) {
    renderer.buildBody(bodyInner);
  } else {
    buildGenericBody(bodyInner, id);
  }
  body.appendChild(bodyInner);

  return {
    id,
    cell,
    body,
    nameEl,
    summaryEl,
    dotEl: dot,
    bucket: 'clean',
  };
}

function ariaStatusFor(
  bucket: PeerGridBucket,
  level: string,
): string {
  if (bucket === 'error') return t('resultProvStatusError');
  if (bucket === 'pending') return t('resultProvStatusPending');
  if (bucket === 'hostile') {
    return level === 'suspicious' ? t('threatSuspicious') : t('threatMalicious');
  }
  if (bucket === 'clean') return level === 'clean' ? t('threatClean') : t('threatUnknown');
  return t('resultProvStatusOk');
}

function applyCellTone(
  slot: MountedPeerSlot,
  payload: ScanResultPayload,
  bucket: PeerGridBucket,
  renderer: PeerCardRenderer,
): void {
  const level = normalizeUiThreatLevel(renderer.chipLevel?.(payload));
  applySevClassList(slot.cell, bucket === 'error' || bucket === 'pending' ? 'neutral' : level);
  slot.cell.classList.toggle('is-error', bucket === 'error');
  slot.cell.classList.toggle('is-pending', bucket === 'pending');
  slot.cell.classList.toggle('is-clean-bucket', bucket === 'clean' && level === 'clean');
  slot.cell.classList.toggle('is-hostile-bucket', bucket === 'hostile');

  slot.dotEl.textContent = bucket === 'error' ? '!' : '';
  slot.dotEl.classList.toggle('is-error-mark', bucket === 'error');

  const summary =
    bucket === 'error'
      ? t('resultProvStatusError')
      : bucket === 'pending'
        ? t('resultProvStatusPending')
        : renderer.chipSummary(payload) || '—';
  slot.summaryEl.textContent = summary;
  slot.nameEl.textContent = renderer.shortId;
  slot.cell.setAttribute(
    'aria-label',
    t('resultProvChipAria', {
      peer: peerDisplayTitle(renderer),
      summary,
      status: ariaStatusFor(bucket, level),
    }),
  );
  slot.bucket = bucket;
}

function closePeerDetail(): void {
  const trigger = selectedPeerId ? mounted.get(selectedPeerId)?.cell : undefined;
  markUserOpenTouched();
  setSelectedPeer(null);
  trigger?.focus({ preventScroll: true });
}

function setSelectedPeer(
  peerId: string | null,
  opts: { expandClean?: boolean; scroll?: boolean; forceBody?: boolean } = {},
): void {
  const wasHidden = !chrome || chrome.detail.hidden;
  const sameSelection = peerId === selectedPeerId;
  const wantOpen = !!peerId && mounted.has(peerId);
  const detailOpen = !!chrome && !chrome.detail.hidden;
  // Mid-stream remount re-selects the same open peer — chip sync only, skip imports.
  if (sameSelection && wantOpen === detailOpen && !opts.forceBody && !opts.expandClean) {
    for (const [id, slot] of mounted) {
      const selected = id === peerId;
      slot.cell.classList.toggle('is-selected', selected);
      slot.cell.setAttribute('aria-pressed', selected ? 'true' : 'false');
      slot.body.hidden = !selected;
    }
    return;
  }
  selectedPeerId = peerId;
  for (const [id, slot] of mounted) {
    const selected = id === peerId;
    slot.cell.classList.toggle('is-selected', selected);
    slot.cell.setAttribute('aria-pressed', selected ? 'true' : 'false');
    slot.body.hidden = !selected;
  }
  if (chrome) {
    const hasSelection = !!peerId && mounted.has(peerId);
    chrome.detail.hidden = !hasSelection;
    chrome.detail.classList.toggle('is-open', hasSelection);
    if (hasSelection) {
      const slot = mounted.get(peerId!);
      const renderer = getPeerCardRenderer(peerId!);
      chrome.detailTitle.textContent = renderer
        ? peerDisplayTitle(renderer)
        : peerId || '';
      if (slot?.bucket === 'clean' || opts.expandClean) {
        chrome.cleanGroup.open = true;
      }
      if (opts.scroll !== false && wasHidden) {
        chrome.detail.scrollIntoView({ block: 'nearest' });
      }
      const payloadAtOpen = lastPayload;
      if (payloadAtOpen) {
        syncSelectedPeerReportLink(payloadAtOpen, peerId!, chrome.detailReport);
        const openedPeerId = peerId;
        // Lazy chunks resolve later: use the newest payload, and skip if the
        // selection moved or the result was cleared meanwhile.
        const currentPayload = (): ScanResultPayload | null =>
          selectedPeerId === openedPeerId ? lastPayload : null;
        void import('./peer-retry').then(({ syncPeerRetryButtons }) => {
          const latest = currentPayload();
          if (latest) syncPeerRetryButtons(latest);
        });
        // Mid-stream may have skipped non-selected bodies — paint on open.
        void import('./cards').then(({ renderPeerThreatCards }) => {
          const latest = currentPayload();
          if (latest) renderPeerThreatCards(latest, { bodies: 'selected' });
        });
      } else {
        clearElement(chrome.detailReport);
        chrome.detailReport.hidden = true;
        clearElement(chrome.detailRetry);
        chrome.detailRetry.hidden = true;
      }
      // Report and/or retry keep the action strip visible.
      chrome.detailActions.hidden =
        chrome.detailReport.hidden && chrome.detailRetry.hidden;
    } else {
      chrome.detailTitle.textContent = '';
      clearElement(chrome.detailReport);
      chrome.detailReport.hidden = true;
      clearElement(chrome.detailRetry);
      chrome.detailRetry.hidden = true;
      chrome.detailActions.hidden = true;
    }
  }
}

/** Currently open peer detail id (null when closed). */
export function getSelectedPeerId(): string | null {
  return selectedPeerId;
}

function pickDominantPeerId(payload: ScanResultPayload): string | null {
  let bestId: string | null = null;
  let bestScore = -1;
  for (const id of mounted.keys()) {
    const renderer = getPeerCardRenderer(id);
    const score = renderer?.dominanceScore?.(payload);
    if (typeof score === 'number' && score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }
  return bestId;
}

/** Peer DOM ref'lerini mount edilen shell'lerden yeniler. */
export function bindPeerDomRefs(): void {
  const host = dom.resultPeerSlots;
  if (!host) {
    return;
  }
  dom.resultThreatDashboard = host;
  dom.resultVtDetails = host.querySelector('#result-vt-details') as HTMLElement | null;
  dom.resultVtPill = null;
  dom.resultVtInlineSummary = null;
  dom.btnVtReanalyze = host.querySelector('#btn-vt-reanalyze') as HTMLButtonElement | null;
  dom.vtReanalyzeStatus = host.querySelector('#result-vt-reanalyze-status');
  dom.resultVtFreshness = host.querySelector('#result-vt-freshness');
  dom.resultChart = host.querySelector('#result-chart');
  dom.resultChartRatio = host.querySelector('#result-chart-ratio');
  dom.resultChartBar = host.querySelector('#result-chart-bar');
  dom.resultChartLegend = host.querySelector('#result-chart-legend');
  dom.resultVtEmpty = host.querySelector('#result-vt-empty');

  dom.resultAbuseCard = host.querySelector('#result-abuse-card') as HTMLElement | null;
  dom.resultAbusePill = null;
  dom.resultAbuseInlineSummary = null;
  dom.resultAbuseBlock = host.querySelector('#result-abuse-block');

  dom.resultUrlscanCard = host.querySelector('#result-urlscan-card') as HTMLElement | null;
  dom.resultUrlscanBlock = host.querySelector('#result-urlscan-block');

  dom.resultUsomCard = host.querySelector('#result-usom-card') as HTMLElement | null;
  dom.resultUsomPill = null;
  dom.resultUsomInlineSummary = null;
  dom.resultUsomBlock = host.querySelector('#result-usom-block');
}

function shouldMountPeer(payload: ScanResultPayload, renderer: PeerCardRenderer): boolean {
  if (!renderer.applies(payload)) {
    return false;
  }
  const status = peerSlotStatus(payload, renderer.id);
  const pending = isPeerPending(payload, renderer.id);
  const hasData =
    renderer.hasData?.(payload) ?? peerHasRenderableData(payload, renderer.id);

  if (renderer.id === 'vt') {
    return !!(hasData || status === 'ok' || status === 'error' || pending);
  }
  return shouldShowPeerCard({
    status,
    hasData,
    isPendingPeer: pending,
  });
}

function resolveWantedRenderers(payload: ScanResultPayload): PeerCardRenderer[] {
  const wanted: PeerCardRenderer[] = [];
  const byId = new Map<string, PeerCardRenderer>();
  for (const entry of catalogEntriesForResultCards()) {
    const renderer = getPeerCardRenderer(entry.id);
    if (renderer) {
      byId.set(entry.id, { ...renderer, order: entry.resultCardOrder ?? renderer.order });
    }
  }
  for (const renderer of byId.values()) {
    if (shouldMountPeer(payload, renderer)) {
      wanted.push(renderer);
    }
  }
  wanted.sort((a, b) => a.order - b.order);
  return wanted;
}

function buildGridEntries(
  wanted: PeerCardRenderer[],
  payload: ScanResultPayload,
): PeerGridEntry[] {
  return wanted.map((renderer) => {
    const status = peerSlotStatus(payload, renderer.id);
    const pending = isPeerPending(payload, renderer.id) && status !== 'disabled';
    const bucket = classifyPeerForGrid({
      applies: true,
      status,
      pending,
      isHostile: renderer.isHostile?.(payload) === true,
    });
    return {
      id: renderer.id,
      bucket,
      order: renderer.order,
      chipLevel: renderer.chipLevel?.(payload),
    };
  });
}

export function openPeerSlot(peerId: string): void {
  markUserOpenTouched();
  if (selectedPeerId === peerId) {
    setSelectedPeer(null);
    return;
  }
  setSelectedPeer(peerId);
}

/** An explicit provider action keeps its panel selected across streaming updates. */
export function selectPeerSlot(peerId: string): void {
  if (!mounted.has(peerId)) return;
  markUserOpenTouched();
  setSelectedPeer(peerId, { scroll: false });
}

export function getMountedPeerIds(): string[] {
  return [...mounted.keys()];
}

export function getPeerGridGroupsForPayload(payload: ScanResultPayload) {
  const wanted = resolveWantedRenderers(payload);
  return groupPeersForGrid(buildGridEntries(wanted, payload));
}

/** Catalog + registry'ye göre peer shell'leri incremental mount eder. */
export function mountPeerSlots(payload: ScanResultPayload): void {
  const host = dom.resultPeerSlots;
  if (!host) {
    return;
  }

  lastPayload = payload;
  const key = scanIocKey(payload);
  if (syncPeerOpenPolicyIocKey(key)) {
    selectedPeerId = null;
    clearPeerBodyRenderSignatures();
    // VT chart sig cleared from renderThreatDashboard to avoid peer-shell↔render-context cycle.
  }

  const shell = ensureChrome(host);
  const wanted = resolveWantedRenderers(payload);
  const wantedIds = new Set(wanted.map((r) => r.id));
  const groups = groupPeersForGrid(buildGridEntries(wanted, payload));
  let structureChanged = false;

  for (const [id, slot] of [...mounted.entries()]) {
    if (!wantedIds.has(id)) {
      slot.cell.remove();
      slot.body.remove();
      mounted.delete(id);
      structureChanged = true;
      if (selectedPeerId === id) {
        selectedPeerId = null;
      }
    }
  }

  for (const renderer of wanted) {
    let slot = mounted.get(renderer.id);
    if (!slot) {
      slot = createShell(renderer);
      mounted.set(renderer.id, slot);
      shell.detailBodies.appendChild(slot.body);
      structureChanged = true;
    }
  }

  const placeCell = (id: string, parent: HTMLElement, index: number) => {
    const slot = mounted.get(id);
    if (!slot) return;
    const before = parent.children[index] ?? null;
    if (slot.cell !== before) {
      parent.insertBefore(slot.cell, before);
      structureChanged = true;
    }
  };

  groups.flatGrid.forEach((id, index) => placeCell(id, shell.primaryGrid, index));
  groups.cleanGroupIds.forEach((id, index) => placeCell(id, shell.cleanGrid, index));

  for (const [id, slot] of mounted) {
    if (!groups.visible.includes(id)) {
      slot.cell.remove();
    }
  }

  for (const renderer of wanted) {
    const slot = mounted.get(renderer.id);
    if (!slot) continue;
    const entry = buildGridEntries([renderer], payload)[0];
    if (!entry) continue;
    applyCellTone(slot, payload, entry.bucket, renderer);
  }

  shell.primaryGrid.hidden = groups.flatGrid.length === 0;
  if (groups.cleanGroupIds.length > 0) {
    shell.cleanGroup.hidden = false;
    shell.cleanSummaryLabel.textContent = t('resultPeerCleanGroup', {
      n: groups.cleanGroupIds.length,
    });
  } else {
    shell.cleanGroup.hidden = true;
    shell.cleanGroup.open = false;
  }

  if (selectedPeerId && !mounted.has(selectedPeerId)) {
    selectedPeerId = null;
  }
  setSelectedPeer(selectedPeerId, { scroll: false });

  host.hidden = wanted.length === 0;
  if (structureChanged) {
    bindPeerDomRefs();
    hydrateUiIcons(host);
  }
}

export function clearMountedPeers(): void {
  mounted.clear();
  clearPeerOpenPolicy();
  selectedPeerId = null;
  chrome = null;
  lastPayload = null;
  clearPeerBodyRenderSignatures();
  if (dom.resultPeerSlots) {
    clearElement(dom.resultPeerSlots);
    dom.resultPeerSlots.hidden = true;
    dom.resultPeerSlots.classList.remove('result-peer-slots--grid');
  }
}

initPeerOpenPolicy({
  getMountedIds: () => [...mounted.keys()],
  hasMounted: (id) => mounted.has(id),
  pickDominantPeerId,
  resolveGroups: (payload) => {
    const wanted = resolveWantedRenderers(payload);
    return groupPeersForGrid(buildGridEntries(wanted, payload));
  },
  setSelectedPeer,
});
