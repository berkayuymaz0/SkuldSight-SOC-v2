// Peer kart registry kayıtları — VT / Abuse / URLScan / USOM.
import { usomThreatFromLookup } from '@/shared/feeds/usom-address';

import { t } from '@/i18n';
import { abusechCardRenderers } from './render-abusech';
import { otxCardRenderer } from './render-otx';
import { abuseThreatFromScore, ABUSE_DOMINANT_PEER_SCORE, vtThreatFromStats } from '@/shared/threat-level';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';
import {
  peerHasRenderableData,
  peerSignals,
  getPeerSlot,
  resolveAbuseDetail,
  resolvePeerDetail,
  resolveUsomDetail,
  isVtUnavailable,
  resolveVtStats,
  resolveVtUiField,
} from '@/shared/scan/peer-slot-read';
import { resolvePeerSummaryKindForPeer } from '@/shared/scan/peer-summary';
import type { ScanResultPayload } from '@/ui/popup/state';

import { getRegisteredPeerRenderers } from './peer-registry';
import { registerPeerUiKit } from './peer-ui-kit';
import {
  renderAbuseBlock,
  shouldShowAbuseCard,
  syncAbuseCardVisibility,
} from './render-abuse';
import { engineTotals, normalizeUiThreatLevel } from './render-context-shared';
import {
  renderUrlscanBlock,
  shouldShowUrlscanCard,
  syncUrlscanCardVisibility,
  urlscanChipSummary,
} from './render-urlscan';
import {
  renderUsomBlock,
  shouldShowUsomCard,
  syncUsomCardVisibility,
} from './render-usom';
import { getSelectedPeerId } from './peer-shell';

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

  const reanalyzeBtn = el('button', {
    type: 'button',
    id: 'btn-vt-reanalyze',
    class: 'btn-icon btn-vt-reanalyze',
    title: t('vtReanalyzeTitle'),
    'aria-label': t('vtReanalyzeTitle'),
    hidden: 'true',
  });
  const icon = el('span', {
    'data-ui-icon': 'refresh',
    'data-ui-icon-size': '14',
    'data-ui-icon-stroke': '2',
    'aria-hidden': 'true',
  });
  reanalyzeBtn.appendChild(icon);
  head.appendChild(reanalyzeBtn);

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

  const empty = el('div', {
    id: 'result-vt-empty',
    class: 'result-threat-empty',
    hidden: 'true',
  });
  empty.textContent = t('resultVtNoStats');

  body.replaceChildren(head, reanalyze, freshness, chart, empty);
}

function buildAbuseBody(body: HTMLElement): void {
  const wrap = el('div', { id: 'result-abuse-wrap', class: 'result-abuse-inner' });
  wrap.appendChild(el('div', { id: 'result-abuse-block', class: 'result-abuse-block' }));
  body.replaceChildren(wrap);
}

function buildUrlscanBody(body: HTMLElement): void {
  const wrap = el('div', { id: 'result-urlscan-wrap', class: 'result-usom-inner' });
  wrap.appendChild(el('div', { id: 'result-urlscan-block', class: 'result-usom-block' }));
  body.replaceChildren(wrap);
}

function buildUsomBody(body: HTMLElement): void {
  const wrap = el('div', { id: 'result-usom-wrap', class: 'result-usom-inner' });
  wrap.appendChild(el('div', { id: 'result-usom-block', class: 'result-usom-block' }));
  body.replaceChildren(wrap);
}

function vtChipSummary(payload: ScanResultPayload): string {
  if (isVtUnavailable(payload)) {
    return t('vtNotConfiguredShort');
  }
  const status = peerSlotStatus(payload, 'vt');
  const kind = resolvePeerSummaryKindForPeer(payload, 'vt');
  if (kind === 'pending') {
    return '…';
  }
  if (status === 'disabled') {
    return t('vtNotConfiguredShort');
  }
  if (kind === 'error') {
    const slot = getPeerSlot(payload, 'vt');
    if (slot?.errorKey && t(slot.errorKey) !== slot.errorKey) {
      return t(slot.errorKey, slot.errorVars);
    }
    return t('resultProvStatusError');
  }
  if (resolveVtUiField(payload, 'vtNotFound') === true) {
    return t('resultVtNotFoundShort');
  }
  const totals = engineTotals(resolveVtStats(payload));
  if (totals.sum <= 0) {
    return t('resultVtNotFoundShort');
  }
  return `${totals.detected}/${totals.sum}`;
}

function abuseChipSummary(payload: ScanResultPayload): string {
  const kind = resolvePeerSummaryKindForPeer(payload, 'abuse');
  if (kind === 'pending') {
    return '…';
  }
  const signals = peerSignals(payload, 'abuse');
  if (signals?.score != null && Number.isFinite(Number(signals.score))) {
    const status = peerSlotStatus(payload, 'abuse');
    if (status !== 'error' && status !== 'disabled') {
      return String(Math.round(Number(signals.score)));
    }
  }
  const abuse = resolveAbuseDetail(payload) as
    | { ok?: boolean; score?: number; error?: string }
    | undefined;
  if (abuse?.ok === true && abuse.score != null && Number.isFinite(Number(abuse.score))) {
    return String(Math.round(Number(abuse.score)));
  }
  if (abuse?.error === 'not_configured') {
    return t('abuseNotConfiguredShort');
  }
  if (abuse || kind === 'error') {
    const slot = getPeerSlot(payload, 'abuse');
    const errorKey =
      (typeof (abuse as { errorKey?: string } | undefined)?.errorKey === 'string'
        ? (abuse as { errorKey?: string }).errorKey
        : undefined) || slot?.errorKey;
    if (errorKey && t(errorKey) !== errorKey) {
      return t(errorKey, slot?.errorVars || (abuse as { errorVars?: Record<string, string | number> } | undefined)?.errorVars);
    }
    return t('resultProvStatusError');
  }
  return '—';
}

function usomChipSummary(payload: ScanResultPayload): string {
  const status = peerSlotStatus(payload, 'usom');
  const kind = resolvePeerSummaryKindForPeer(payload, 'usom');
  if (kind === 'pending') {
    return '…';
  }
  const signals = peerSignals(payload, 'usom');
  if (typeof signals?.listed === 'boolean' && status !== 'error') {
    return signals.listed === true ? t('usomListedCell') : t('usomNotListedCell');
  }
  const usom = resolveUsomDetail(payload) as
    | { ok?: boolean; listed?: boolean; errorKey?: string; errorVars?: Record<string, string | number> }
    | undefined;
  if (!usom) {
    return kind === 'error' ? t('resultProvStatusError') : '—';
  }
  if (usom.ok !== true || kind === 'error') {
    const slot = getPeerSlot(payload, 'usom');
    const errorKey = usom.errorKey || slot?.errorKey;
    if (errorKey && t(errorKey) !== errorKey) {
      return t(errorKey, usom.errorVars || slot?.errorVars);
    }
    return t('resultProvStatusError');
  }
  return usom.listed === true ? t('usomListedCell') : t('usomNotListedCell');
}

const DOMINANCE_VT = 100;
const DOMINANCE_ABUSE = 200;
const DOMINANCE_URLSCAN = 250;
const DOMINANCE_USOM = 300;

let registered = false;

/** Popup boot — peer kart renderer'larını kaydeder. */
export function ensurePeerCardRenderersRegistered(): void {
  if (registered) {
    return;
  }
  registered = true;

  registerPeerUiKit([
    otxCardRenderer,
    ...abusechCardRenderers,
    {
      id: 'vt',
      order: 10,
      shortId: 'VT',
      applies: (p) => ['ip', 'domain', 'url', 'file'].includes(String(p.iocKind || '')),
      chipSummary: vtChipSummary,
      chipLevel: (p) => {
        const status = peerSlotStatus(p, 'vt');
        if (
          isVtUnavailable(p) ||
          status === 'error' ||
          status === 'disabled' ||
          status === 'pending' ||
          isPeerPending(p, 'vt')
        ) {
          return 'neutral';
        }
        const signals = peerSignals(p, 'vt');
        if (signals?.threatLevel) {
          return normalizeUiThreatLevel(signals.threatLevel);
        }
        return normalizeUiThreatLevel(
          resolveVtUiField<string>(p, 'threatLevelVt') ||
            vtThreatFromStats(resolveVtStats(p)),
        );
      },
      isHostile: (p) => {
        const status = peerSlotStatus(p, 'vt');
        if (
          isVtUnavailable(p) ||
          status === 'error' ||
          status === 'disabled' ||
          status === 'pending' ||
          isPeerPending(p, 'vt')
        ) {
          return false;
        }
        const level = normalizeUiThreatLevel(
          peerSignals(p, 'vt')?.threatLevel ||
            resolveVtUiField<string>(p, 'threatLevelVt') ||
            vtThreatFromStats(resolveVtStats(p)),
        );
        return level === 'malicious' || level === 'suspicious';
      },
      hasData: (p) => peerHasRenderableData(p, 'vt'),
      buildBody: buildVtBody,
      displayTitle: () => t('resultVtProvider'),
      dominanceScore: (p) => {
        if (
          resolveVtStats(p) ||
          resolveVtUiField(p, 'vtNotFound') === true ||
          isVtUnavailable(p) ||
          peerSlotStatus(p, 'vt') === 'error'
        ) {
          return DOMINANCE_VT;
        }
        return null;
      },
      render: () => {
        /* chart: renderThreatDashboard */
      },
    },
    {
      id: 'abuse',
      order: 20,
      shortId: 'Abuse',
      applies: shouldShowAbuseCard,
      chipSummary: abuseChipSummary,
      chipLevel: (p) => {
        const status = peerSlotStatus(p, 'abuse');
        if (
          status === 'error' ||
          status === 'disabled' ||
          status === 'pending' ||
          isPeerPending(p, 'abuse')
        ) {
          return 'neutral';
        }
        const signals = peerSignals(p, 'abuse');
        if (signals?.threatLevel) {
          return normalizeUiThreatLevel(signals.threatLevel);
        }
        const abuse = resolveAbuseDetail(p) as { ok?: boolean; score?: number } | undefined;
        if (abuse?.ok === true && abuse.score != null) {
          return normalizeUiThreatLevel(abuseThreatFromScore(Number(abuse.score)));
        }
        return 'neutral';
      },
      isHostile: (p) => {
        const status = peerSlotStatus(p, 'abuse');
        if (
          status === 'error' ||
          status === 'disabled' ||
          status === 'pending' ||
          isPeerPending(p, 'abuse')
        ) {
          return false;
        }
        const signals = peerSignals(p, 'abuse');
        const abuse = resolveAbuseDetail(p) as { ok?: boolean; score?: number } | undefined;
        const score =
          typeof signals?.score === 'number'
            ? signals.score
            : abuse?.ok === true && abuse.score != null
              ? Number(abuse.score)
              : NaN;
        if (!Number.isFinite(score)) return false;
        const level = normalizeUiThreatLevel(
          signals?.threatLevel || abuseThreatFromScore(score),
        );
        return level === 'malicious' || level === 'suspicious';
      },
      hasData: (p) => peerHasRenderableData(p, 'abuse'),
      buildBody: buildAbuseBody,
      displayTitle: () => t('abuseBlockTitle'),
      dominanceScore: (p) => {
        const signals = peerSignals(p, 'abuse');
        const abuse = resolveAbuseDetail(p) as { ok?: boolean; score?: number } | undefined;
        const score =
          typeof signals?.score === 'number'
            ? signals.score
            : abuse?.ok === true && abuse.score != null
              ? Number(abuse.score)
              : NaN;
        if (Number.isFinite(score) && score >= ABUSE_DOMINANT_PEER_SCORE) {
          return DOMINANCE_ABUSE;
        }
        return null;
      },
      syncVisibility: syncAbuseCardVisibility,
      render: renderAbuseBlock,
    },
    {
      id: 'urlscan',
      order: 25,
      shortId: 'URL',
      applies: shouldShowUrlscanCard,
      chipSummary: urlscanChipSummary,
      chipLevel: (payload) => {
        const status = peerSlotStatus(payload, 'urlscan');
        if (status === 'error' || status === 'disabled' || status === 'pending') return 'neutral';
        const level = peerSignals(payload, 'urlscan')?.threatLevel;
        return level ? normalizeUiThreatLevel(level) : 'neutral';
      },
      isHostile: (payload) => {
        if (peerSlotStatus(payload, 'urlscan') !== 'ok') return false;
        const detail = resolvePeerDetail(payload, 'urlscan');
        return detail?.classification === 'malicious';
      },
      hasData: (payload) => peerHasRenderableData(payload, 'urlscan'),
      buildBody: buildUrlscanBody,
      displayTitle: () => t('urlscanBlockTitle'),
      dominanceScore: (payload) => {
        const detail = resolvePeerDetail(payload, 'urlscan');
        return detail?.classification === 'malicious' ? DOMINANCE_URLSCAN : null;
      },
      syncVisibility: syncUrlscanCardVisibility,
      render: renderUrlscanBlock,
    },
    {
      id: 'usom',
      order: 30,
      shortId: 'USOM',
      applies: shouldShowUsomCard,
      chipSummary: usomChipSummary,
      chipLevel: (p) => {
        const status = peerSlotStatus(p, 'usom');
        if (
          status === 'error' ||
          status === 'disabled' ||
          status === 'pending' ||
          isPeerPending(p, 'usom')
        ) {
          return 'neutral';
        }
        const usom = resolveUsomDetail(p) as { ok?: boolean; listed?: boolean } | undefined;
        if (usom?.ok === true) return normalizeUiThreatLevel(usomThreatFromLookup(usom));
        return 'neutral';
      },
      isHostile: (p) => {
        const status = peerSlotStatus(p, 'usom');
        if (
          status === 'error' ||
          status === 'disabled' ||
          status === 'pending' ||
          isPeerPending(p, 'usom')
        ) {
          return false;
        }
        const signals = peerSignals(p, 'usom');
        if (signals?.listed === true) return true;
        const usom = resolveUsomDetail(p) as { ok?: boolean; listed?: boolean } | undefined;
        if (usom?.ok === true && usom.listed === true) return true;
        return normalizeUiThreatLevel(signals?.threatLevel) === 'malicious';
      },
      hasData: (p) => peerHasRenderableData(p, 'usom'),
      buildBody: buildUsomBody,
      displayTitle: () => t('usomBlockTitle'),
      dominanceScore: (p) => {
        const signals = peerSignals(p, 'usom');
        if (signals?.listed === true) {
          return DOMINANCE_USOM;
        }
        const usom = resolveUsomDetail(p) as { ok?: boolean; listed?: boolean } | undefined;
        if (usom?.ok === true && usom.listed === true) {
          return DOMINANCE_USOM;
        }
        return null;
      },
      syncVisibility: syncUsomCardVisibility,
      render: renderUsomBlock,
    },
  ]);
}

const lastPeerBodySig = new Map<string, string>();

export type RenderPeerThreatCardsOptions = {
  /** Mid-stream: paint selected peer body only; chips still update via mount. */
  bodies?: 'all' | 'selected';
};

function peerBodySignature(payload: ScanResultPayload, peerId: string): string {
  const slot = getPeerSlot(payload, peerId) ?? {};
  // Unwrap nested peer bags ({ urlscan: {...} }, { abuseipdb: {...} }, …).
  const detail = resolvePeerDetail(payload, peerId) ?? null;
  const latest =
    detail?.latest && typeof detail.latest === 'object'
      ? (detail.latest as Record<string, unknown>)
      : undefined;
  const signals = peerSignals(payload, peerId);
  const reports = Array.isArray(detail?.reports) ? detail.reports.length : '';
  const matches = Array.isArray(detail?.matches) ? detail.matches.length : '';
  const brandsRaw = latest?.brands ?? detail?.brands;
  const brands = Array.isArray(brandsRaw)
    ? `${brandsRaw.length}:${brandsRaw.slice(0, 3).map(String).join(',')}`
    : '';
  return [
    peerSlotStatus(payload, peerId),
    String(slot.errorKey ?? ''),
    String(slot.error ?? ''),
    String(signals?.threatLevel ?? ''),
    String(detail?.found ?? ''),
    String(
      detail?.score ??
        latest?.score ??
        signals?.score ??
        detail?.abuseConfidenceScore ??
        '',
    ),
    String(detail?.listed ?? ''),
    String(detail?.pulseCount ?? ''),
    String(detail?.classification ?? ''),
    String(latest?.uuid ?? detail?.uuid ?? ''),
    String(detail?.total ?? ''),
    String(detail?.totalReports ?? ''),
    String(reports),
    String(matches),
    brands,
    String(latest?.title ?? detail?.title ?? '').slice(0, 48),
    String(latest?.pageUrl ?? latest?.domain ?? ''),
  ].join('\0');
}

/** Drop body-signature cache (new IoC / full remount). */
export function clearPeerBodyRenderSignatures(): void {
  lastPeerBodySig.clear();
}

/** Catalog sırasıyla peer body render (mount sonrası). */
export function renderPeerThreatCards(
  payload: ScanResultPayload,
  opts: RenderPeerThreatCardsOptions = {},
): void {
  ensurePeerCardRenderersRegistered();
  const selected = getSelectedPeerId();
  const bodies = opts.bodies ?? 'all';
  for (const card of getRegisteredPeerRenderers()) {
    if (!card.applies(payload)) {
      card.syncVisibility?.(payload);
      lastPeerBodySig.delete(card.id);
      continue;
    }
    card.syncVisibility?.(payload);
    // Mid-stream paints selected body only (isHostile is false while pending).
    const shouldRenderBody = bodies === 'all' || card.id === selected;
    if (!shouldRenderBody) {
      continue;
    }
    const sig = peerBodySignature(payload, card.id);
    if (lastPeerBodySig.get(card.id) === sig) {
      continue;
    }
    card.render(payload);
    lastPeerBodySig.set(card.id, sig);
  }
}
