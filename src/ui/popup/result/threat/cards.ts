// Peer kart registry kayıtları — VT / Abuse / USOM.

import { t } from '@/i18n';
import { abuseThreatFromScore, vtThreatFromStats } from '@/shared/threat-level';
import type { ScanResultPayload } from '@/ui/popup/state';

import { getRegisteredPeerRenderers, registerPeerCardRenderer } from './peer-registry';
import {
  renderAbuseBlock,
  shouldShowAbuseCard,
  syncAbuseCardVisibility,
} from './render-abuse';
import { engineTotals, normalizeUiThreatLevel } from './render-context-shared';
import {
  renderUsomBlock,
  shouldShowUsomCard,
  syncUsomCardVisibility,
} from './render-usom';

function peerSlotStatus(payload: ScanResultPayload, id: string): string | undefined {
  const slot = payload.peerSlots?.[id];
  return typeof slot?.status === 'string' ? slot.status : undefined;
}

function vtChipSummary(payload: ScanResultPayload): string {
  if (payload.vtUnavailable) {
    return t('vtNotConfiguredShort');
  }
  const totals = engineTotals(payload.stats);
  if (totals.sum <= 0) {
    return '—';
  }
  return `${totals.detected}/${totals.sum}`;
}

function abuseChipSummary(payload: ScanResultPayload): string {
  const abuse = payload.abuseipdb as { ok?: boolean; score?: number; error?: string } | undefined;
  if (abuse?.ok === true && abuse.score != null && Number.isFinite(Number(abuse.score))) {
    return String(Math.round(Number(abuse.score)));
  }
  if (abuse?.error === 'not_configured') {
    return t('abuseNotConfiguredShort');
  }
  if (payload.asyncPeersPending && !abuse) {
    return '…';
  }
  return abuse ? '!' : '—';
}

function usomChipSummary(payload: ScanResultPayload): string {
  const usom = payload.usom as { ok?: boolean; listed?: boolean } | undefined;
  if (!usom) {
    return payload.asyncPeersPending ? '…' : '—';
  }
  if (usom.ok !== true) {
    return '!';
  }
  return usom.listed === true ? t('usomListedShort') : t('usomNotListedShort');
}

let registered = false;

/** Popup boot — peer kart renderer'larını kaydeder. */
export function ensurePeerCardRenderersRegistered(): void {
  if (registered) {
    return;
  }
  registered = true;

  registerPeerCardRenderer({
    id: 'vt',
    order: 10,
    shortId: 'VT',
    applies: (p) => ['ip', 'domain', 'url', 'file'].includes(String(p.iocKind || '')),
    chipSummary: vtChipSummary,
    chipLevel: (p) => {
      const status = peerSlotStatus(p, 'vt');
      if (p.vtUnavailable || status === 'error' || status === 'disabled') {
        return 'neutral';
      }
      return normalizeUiThreatLevel(p.threatLevelVt || vtThreatFromStats(p.stats));
    },
    isHostile: (p) => {
      const level = normalizeUiThreatLevel(p.threatLevelVt || vtThreatFromStats(p.stats));
      return level === 'malicious' || level === 'suspicious';
    },
    render: () => {
      /* chart: renderThreatDashboard */
    },
  });

  registerPeerCardRenderer({
    id: 'abuse',
    order: 20,
    shortId: 'ABU',
    applies: shouldShowAbuseCard,
    chipSummary: abuseChipSummary,
    chipLevel: (p) => {
      const status = peerSlotStatus(p, 'abuse');
      if (status === 'error' || status === 'disabled') return 'neutral';
      const abuse = p.abuseipdb as { ok?: boolean; score?: number } | undefined;
      if (p.threatLevelAbuse) {
        return normalizeUiThreatLevel(p.threatLevelAbuse);
      }
      if (abuse?.ok === true && abuse.score != null) {
        return normalizeUiThreatLevel(abuseThreatFromScore(Number(abuse.score)));
      }
      return 'neutral';
    },
    isHostile: (p) => {
      const abuse = p.abuseipdb as { ok?: boolean; score?: number } | undefined;
      if (abuse?.ok !== true || abuse.score == null) return false;
      const level = normalizeUiThreatLevel(
        p.threatLevelAbuse || abuseThreatFromScore(Number(abuse.score)),
      );
      return level === 'malicious' || level === 'suspicious';
    },
    syncVisibility: syncAbuseCardVisibility,
    render: renderAbuseBlock,
  });

  registerPeerCardRenderer({
    id: 'usom',
    order: 30,
    shortId: 'USOM',
    applies: shouldShowUsomCard,
    chipSummary: usomChipSummary,
    chipLevel: (p) => {
      const status = peerSlotStatus(p, 'usom');
      if (status === 'error' || status === 'disabled') return 'neutral';
      if (p.threatLevelUsom) {
        return normalizeUiThreatLevel(p.threatLevelUsom);
      }
      const usom = p.usom as { ok?: boolean; listed?: boolean } | undefined;
      if (usom?.ok === true && usom.listed === true) return 'malicious';
      if (usom?.ok === true) return 'clean';
      return 'neutral';
    },
    isHostile: (p) => {
      const usom = p.usom as { ok?: boolean; listed?: boolean } | undefined;
      if (usom?.ok === true && usom.listed === true) return true;
      return normalizeUiThreatLevel(p.threatLevelUsom) === 'malicious';
    },
    syncVisibility: syncUsomCardVisibility,
    render: renderUsomBlock,
  });
}

/** Catalog sırasıyla peer body render (mount sonrası). */
export function renderPeerThreatCards(payload: ScanResultPayload): void {
  ensurePeerCardRenderersRegistered();
  for (const card of getRegisteredPeerRenderers()) {
    if (!card.applies(payload)) {
      card.syncVisibility?.(payload);
      continue;
    }
    card.syncVisibility?.(payload);
    card.render(payload);
  }
}
