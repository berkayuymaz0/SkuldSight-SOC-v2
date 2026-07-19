// Dinamik peer kart shell — catalog sırası; HTML’e sabit <details> yok.
// Incremental mount: Phase B / reanalyze shell’i yıkmaz; open state korunur.

import { t } from '@/i18n';
import { catalogEntriesForResultCards } from '@/shared/integrations/catalog';
import { shouldShowPeerCard } from '@/shared/scan/presentation';
import { ABUSE_DOMINANT_PEER_SCORE } from '@/shared/threat-level';
import { clearElement } from '@/ui/popup/helpers';
import { hydrateUiIcons } from '@/shared/ui-icons';
import { dom } from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';

import { getPeerCardRenderer, type PeerCardRenderer } from './peer-registry';
import { applySevClassList } from './render-context-shared';

export type MountedPeerSlot = {
  id: string;
  details: HTMLDetailsElement;
  pill: HTMLElement;
  inlineSummary: HTMLElement;
  body: HTMLElement;
};

const mounted = new Map<string, MountedPeerSlot>();

/** Kullanıcı peer açtı/kapattıysa open-policy bir daha zorlamaz. */
let userOpenTouched = false;
let lastPolicyIocKey = '';
let lastAppliedPolicySig = '';

function peerSlotStatus(payload: ScanResultPayload, id: string): string | undefined {
  const slot = payload.peerSlots?.[id];
  return typeof slot?.status === 'string' ? slot.status : undefined;
}

function scanIocKey(payload: ScanResultPayload): string {
  return `${String(payload.iocKind || '')}|${String(payload.ioc || '')}`;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'hidden') {
      node.hidden = v === 'true' || v === '';
    } else {
      node.setAttribute(k, v);
    }
  }
  if (text != null) {
    node.textContent = text;
  }
  return node;
}

function buildVtBody(body: HTMLElement): void {
  const head = el('div', { class: 'result-chart-head' });
  head.appendChild(el('p', { class: 'result-chart-caption' }, t('resultVtEnginesCaption')));

  const reanalyze = el('p', {
    id: 'result-vt-reanalyze-status',
    class: 'result-vt-reanalyze-status',
    'aria-live': 'polite',
    hidden: 'true',
  });
  const freshness = el('p', {
    id: 'result-vt-freshness',
    class: 'result-vt-freshness',
    'aria-live': 'polite',
    hidden: 'true',
  });

  const chart = el('div', { id: 'result-chart', class: 'result-chart', hidden: 'true' });
  const meta = el('div', { class: 'result-chart-meta' });
  meta.appendChild(
    el('span', { class: 'result-chart-ratio', id: 'result-chart-ratio', 'aria-live': 'polite' }),
  );
  const bar = el('div', {
    id: 'result-chart-bar',
    class: 'result-chart-bar',
    role: 'progressbar',
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    'aria-valuenow': '0',
  });
  const legend = el('p', {
    id: 'result-chart-legend',
    class: 'result-chart-legend',
    'aria-hidden': 'true',
    hidden: 'true',
  });
  chart.appendChild(meta);
  chart.appendChild(bar);
  chart.appendChild(legend);

  const empty = el(
    'p',
    { id: 'result-vt-empty', class: 'result-threat-empty', hidden: 'true' },
    t('resultVtNoStats'),
  );

  body.replaceChildren(head, reanalyze, freshness, chart, empty);
}

function buildAbuseBody(body: HTMLElement): void {
  const wrap = el('div', { id: 'result-abuse-wrap', class: 'result-abuse-inner' });
  wrap.appendChild(el('div', { id: 'result-abuse-block', class: 'result-abuse-block' }));
  body.replaceChildren(wrap);
}

function buildUsomBody(body: HTMLElement): void {
  const wrap = el('div', { id: 'result-usom-wrap', class: 'result-usom-inner' });
  wrap.appendChild(el('div', { id: 'result-usom-block', class: 'result-usom-block' }));
  body.replaceChildren(wrap);
}

function buildGenericBody(body: HTMLElement, id: string): void {
  const root = document.createElement('div');
  root.className = 'result-peer-body-root';
  root.dataset.peerBodyRoot = id;
  body.replaceChildren(root);
}

function logoLabel(id: string): string {
  if (id === 'vt') return 'VT';
  if (id === 'abuse') return 'ABU';
  if (id === 'usom') return 'USOM';
  return id.slice(0, 3).toUpperCase();
}

function peerDisplayTitle(id: string): string {
  if (id === 'vt') return t('resultVtProvider');
  if (id === 'abuse') return t('abuseBlockTitle');
  if (id === 'usom') return t('usomBlockTitle');
  return id;
}

function pickDominantPeerId(payload: ScanResultPayload): string | null {
  const usom = payload.usom as { ok?: boolean; listed?: boolean } | undefined;
  if (mounted.has('usom') && usom?.ok === true && usom.listed === true) {
    return 'usom';
  }
  if (mounted.has('abuse')) {
    const abuse = payload.abuseipdb as { ok?: boolean; score?: number } | undefined;
    const score = abuse?.ok === true && abuse.score != null ? Number(abuse.score) : NaN;
    if (Number.isFinite(score) && score >= ABUSE_DOMINANT_PEER_SCORE) {
      return 'abuse';
    }
  }
  if (mounted.has('vt') && (payload.stats || payload.vtUnavailable)) {
    return 'vt';
  }
  return null;
}

function closeOtherPeers(exceptId: string): void {
  for (const [id, slot] of mounted) {
    if (id !== exceptId) {
      slot.details.open = false;
    }
  }
}

function wireAccordion(slot: MountedPeerSlot): void {
  slot.details.addEventListener('toggle', () => {
    if (!slot.details.open) {
      return;
    }
    userOpenTouched = true;
    closeOtherPeers(slot.id);
  });
}

function createShell(id: string): MountedPeerSlot {
  const details = document.createElement('details');
  details.className = `result-threat-card result-threat-card--${id} result-threat-collapsible`;
  details.dataset.peerId = id;
  details.id =
    id === 'vt'
      ? 'result-vt-details'
      : id === 'abuse'
        ? 'result-abuse-card'
        : id === 'usom'
          ? 'result-usom-card'
          : `result-peer-${id}`;

  const summary = document.createElement('summary');
  summary.className = 'result-threat-collapsible-summary';
  summary.id = `result-${id}-heading`;

  const main = document.createElement('span');
  main.className = 'result-threat-summary-main';
  const brand = document.createElement('span');
  brand.className = 'result-provider-brand';
  const logo = document.createElement('span');
  logo.className = `result-provider-logo result-provider-logo--${id}`;
  logo.setAttribute('aria-hidden', 'true');
  logo.textContent = logoLabel(id);
  const titleEl = document.createElement('span');
  titleEl.className = 'result-provider-title';
  titleEl.textContent = peerDisplayTitle(id);
  brand.appendChild(logo);
  brand.appendChild(titleEl);
  const pill = document.createElement('span');
  pill.className = 'result-provider-pill';
  pill.id =
    id === 'vt'
      ? 'result-vt-pill'
      : id === 'abuse'
        ? 'result-abuse-pill'
        : id === 'usom'
          ? 'result-usom-pill'
          : `result-${id}-pill`;
  pill.hidden = true;
  main.appendChild(brand);
  main.appendChild(pill);

  const actions = document.createElement('span');
  actions.className = 'result-threat-summary-actions';
  const inline = document.createElement('span');
  inline.className = 'result-threat-inline-summary';
  inline.id =
    id === 'vt'
      ? 'result-vt-inline-summary'
      : id === 'abuse'
        ? 'result-abuse-inline-summary'
        : id === 'usom'
          ? 'result-usom-inline-summary'
          : `result-${id}-inline-summary`;
  inline.setAttribute('aria-live', 'polite');
  actions.appendChild(inline);

  if (id === 'vt') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'btn-vt-reanalyze';
    btn.className = 'btn-icon btn-vt-reanalyze';
    btn.hidden = true;
    btn.title = t('vtReanalyzeTitle');
    btn.setAttribute('aria-label', t('vtReanalyzeTitle'));
    const icon = document.createElement('span');
    icon.setAttribute('data-ui-icon', 'refresh');
    icon.setAttribute('data-ui-icon-size', '14');
    icon.setAttribute('data-ui-icon-stroke', '2');
    icon.setAttribute('aria-hidden', 'true');
    btn.appendChild(icon);
    actions.appendChild(btn);
  }

  summary.appendChild(main);
  summary.appendChild(actions);

  const body = document.createElement('div');
  body.className = 'result-threat-collapsible-body';
  if (id === 'vt') buildVtBody(body);
  else if (id === 'abuse') buildAbuseBody(body);
  else if (id === 'usom') buildUsomBody(body);
  else buildGenericBody(body, id);

  details.appendChild(summary);
  details.appendChild(body);

  const slot: MountedPeerSlot = { id, details, pill, inlineSummary: inline, body };
  wireAccordion(slot);
  return slot;
}

/** Peer DOM ref'lerini mount edilen shell'lerden yeniler. */
export function bindPeerDomRefs(): void {
  const host = dom.resultPeerSlots;
  if (!host) {
    return;
  }
  dom.resultThreatDashboard = host;
  dom.resultVtDetails = host.querySelector('#result-vt-details') as HTMLDetailsElement | null;
  dom.resultVtPill = host.querySelector('#result-vt-pill');
  dom.resultVtInlineSummary = host.querySelector('#result-vt-inline-summary');
  dom.btnVtReanalyze = host.querySelector('#btn-vt-reanalyze') as HTMLButtonElement | null;
  dom.vtReanalyzeStatus = host.querySelector('#result-vt-reanalyze-status');
  dom.resultVtFreshness = host.querySelector('#result-vt-freshness');
  dom.resultChart = host.querySelector('#result-chart');
  dom.resultChartRatio = host.querySelector('#result-chart-ratio');
  dom.resultChartBar = host.querySelector('#result-chart-bar');
  dom.resultChartLegend = host.querySelector('#result-chart-legend');
  dom.resultVtEmpty = host.querySelector('#result-vt-empty');

  dom.resultAbuseCard = host.querySelector('#result-abuse-card') as HTMLDetailsElement | null;
  dom.resultAbusePill = host.querySelector('#result-abuse-pill');
  dom.resultAbuseInlineSummary = host.querySelector('#result-abuse-inline-summary');
  dom.resultAbuseBlock = host.querySelector('#result-abuse-block');

  dom.resultUsomCard = host.querySelector('#result-usom-card') as HTMLDetailsElement | null;
  dom.resultUsomPill = host.querySelector('#result-usom-pill');
  dom.resultUsomInlineSummary = host.querySelector('#result-usom-inline-summary');
  dom.resultUsomBlock = host.querySelector('#result-usom-block');
}

function shouldMountPeer(payload: ScanResultPayload, renderer: PeerCardRenderer): boolean {
  if (!renderer.applies(payload)) {
    return false;
  }
  const status = peerSlotStatus(payload, renderer.id);
  if (renderer.id === 'vt') {
    return !!(payload.stats || payload.vtUnavailable || status === 'ok' || status === 'error');
  }
  if (renderer.id === 'abuse') {
    return shouldShowPeerCard({
      status,
      hasData: !!payload.abuseipdb,
      asyncPeersPending: payload.asyncPeersPending,
    });
  }
  if (renderer.id === 'usom') {
    return shouldShowPeerCard({
      status,
      hasData: !!payload.usom,
      asyncPeersPending: payload.asyncPeersPending,
    });
  }
  return shouldShowPeerCard({
    status,
    hasData: !!payload.peerSlots?.[renderer.id],
    asyncPeersPending: payload.asyncPeersPending,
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

/**
 * En fazla bir peer otomatik açık (USOM listed > Abuse≥25 > VT).
 * Kullanıcı açtıysa zorlamaz; yeni IoC veya yeni peer setinde yeniden uygular.
 */
export function applyDominantPeerOpenPolicy(payload: ScanResultPayload): void {
  const key = scanIocKey(payload);
  if (key !== lastPolicyIocKey) {
    lastPolicyIocKey = key;
    userOpenTouched = false;
    lastAppliedPolicySig = '';
  }
  if (userOpenTouched) {
    return;
  }
  const winner = pickDominantPeerId(payload);
  const sig = `${key}|${winner || ''}|${[...mounted.keys()].sort().join(',')}`;
  if (sig === lastAppliedPolicySig) {
    return;
  }
  lastAppliedPolicySig = sig;
  for (const [id, slot] of mounted) {
    slot.details.open = id === winner;
  }
}

export function openPeerSlot(peerId: string): void {
  userOpenTouched = true;
  for (const [id, slot] of mounted) {
    slot.details.open = id === peerId;
  }
  mounted.get(peerId)?.details.scrollIntoView({ block: 'nearest' });
}

export function getMountedPeerIds(): string[] {
  return [...mounted.keys()];
}

/** Catalog + registry'ye göre peer shell'leri incremental mount eder. */
export function mountPeerSlots(payload: ScanResultPayload): void {
  const host = dom.resultPeerSlots;
  if (!host) {
    return;
  }

  const key = scanIocKey(payload);
  if (key !== lastPolicyIocKey) {
    lastPolicyIocKey = key;
    userOpenTouched = false;
    lastAppliedPolicySig = '';
  }

  const wanted = resolveWantedRenderers(payload);
  const wantedIds = new Set(wanted.map((r) => r.id));
  let structureChanged = false;

  for (const [id, slot] of [...mounted.entries()]) {
    if (!wantedIds.has(id)) {
      slot.details.remove();
      mounted.delete(id);
      structureChanged = true;
    }
  }

  wanted.forEach((renderer, index) => {
    let slot = mounted.get(renderer.id);
    if (!slot) {
      slot = createShell(renderer.id);
      mounted.set(renderer.id, slot);
      structureChanged = true;
    } else {
      const titleEl = slot.details.querySelector('.result-provider-title');
      if (titleEl) {
        titleEl.textContent = peerDisplayTitle(renderer.id);
      }
    }
    applySevClassList(slot.details, renderer.chipLevel?.(payload) ?? 'neutral');
    const before = host.children[index] ?? null;
    if (slot.details !== before) {
      host.insertBefore(slot.details, before);
      structureChanged = true;
    }
  });

  host.hidden = wanted.length === 0;
  if (structureChanged) {
    bindPeerDomRefs();
    hydrateUiIcons(host);
  }
}

export function clearMountedPeers(): void {
  mounted.clear();
  userOpenTouched = false;
  lastPolicyIocKey = '';
  lastAppliedPolicySig = '';
  if (dom.resultPeerSlots) {
    clearElement(dom.resultPeerSlots);
    dom.resultPeerSlots.hidden = true;
  }
}
