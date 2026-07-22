// USOM summary contributor — ip / domain / url.

import {
  USOM_ADDRESS_PORTAL_URL,
  usomAddressDetailUrl,
} from '@/shared/feeds/usom-address';
import { peerSignals, resolveUsomDetail } from '@/shared/scan/peer-slot-read';
import type { TranslateFn } from '../fields';
import type { PeerFactSlice, SummaryPayloadLike, SummarySectionDef } from '../types';
import type { SummaryContributor } from './registry';

const USOM_KINDS = new Set(['ip', 'domain', 'url']);

const SECTIONS: SummarySectionDef[] = [
  {
    id: 'usom.status',
    group: 'sources',
    labelKey: 'optCopySectionUsomStatus',
    appliesTo: ['ip', 'domain', 'url'],
    defaultOn: { triage: true, report: true },
  },
  {
    id: 'usom.match',
    group: 'sources',
    labelKey: 'optCopySectionUsomMatch',
    appliesTo: ['ip', 'domain', 'url'],
    defaultOn: { triage: false, report: true },
  },
  {
    id: 'usom.link',
    group: 'links',
    labelKey: 'optCopySectionUsomLink',
    appliesTo: ['ip', 'domain', 'url'],
    defaultOn: { triage: true, report: true },
  },
];

function peerStatus(payload: SummaryPayloadLike): string | undefined {
  const s = payload.peerSlots?.usom?.status;
  return typeof s === 'string' ? s : undefined;
}

function sanitizeUsomUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'siberguvenlik.gov.tr') {
      return '';
    }
    if (!parsed.pathname.startsWith('/zararli-baglantilar')) {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

function resolveUsomLink(matchId: number): string {
  const detail = matchId > 0 ? usomAddressDetailUrl(matchId) : '';
  return sanitizeUsomUrl(detail || USOM_ADDRESS_PORTAL_URL);
}

function contribute(payload: SummaryPayloadLike): PeerFactSlice {
  const status = peerStatus(payload);
  if (status === 'disabled' || status === 'skipped') {
    return { status };
  }
  const usom = resolveUsomDetail(payload) || (payload.usom as Record<string, unknown> | undefined);
  if (status === 'error' || (usom && usom.ok !== true && usom.error)) {
    return { status: 'error', error: String(usom?.error || 'usom_error') };
  }
  if (!usom) {
    return { status: status || (payload.asyncPeersPending ? 'pending' : 'ok') };
  }
  if (usom.ok !== true) {
    return { status: 'error', error: 'usom_error' };
  }
  const match = (usom.match as Record<string, unknown> | undefined) || {};
  const desc = match.desc != null ? String(match.desc).slice(0, 160) : '';
  const matchId = match.id != null ? Number(match.id) : 0;
  return {
    status: 'ok',
    data: {
      listed: usom.listed === true,
      matchId,
      type: match.type != null ? String(match.type) : '',
      source: match.source != null ? String(match.source) : '',
      criticality: match.criticality_level != null ? String(match.criticality_level) : '',
      date: match.date != null ? String(match.date).slice(0, 16) : '',
      desc,
      link: resolveUsomLink(matchId),
      threatLevelUsom:
        payload.threatLevelUsom || peerSignals(payload, 'usom')?.threatLevel || '',
    },
  };
}

function renderSection(sectionId: string, slice: PeerFactSlice, t: TranslateFn): string[] {
  if (slice.status === 'disabled' || slice.status === 'skipped') {
    return [];
  }
  if (slice.status === 'error') {
    if (sectionId === 'usom.status') {
      return [t('summaryPeerError', { peer: 'USOM' })];
    }
    return [];
  }
  if (slice.status === 'pending' || !slice.data) {
    return [];
  }
  const d = slice.data;
  const lines: string[] = [];

  if (sectionId === 'usom.status') {
    lines.push(
      d.listed === true ? t('summaryUsomListed') : t('summaryUsomNotListed'),
    );
    return lines;
  }

  if (sectionId === 'usom.match') {
    if (d.listed !== true) {
      return [];
    }
    if (d.type) lines.push(t('summaryUsomField', { field: t('usomFieldType'), value: String(d.type) }));
    if (d.source) {
      lines.push(t('summaryUsomField', { field: t('usomFieldSource'), value: String(d.source) }));
    }
    if (d.criticality) {
      lines.push(
        t('summaryUsomField', {
          field: t('usomFieldCriticality'),
          value: String(d.criticality),
        }),
      );
    }
    if (d.date) {
      lines.push(t('summaryUsomField', { field: t('usomFieldDate'), value: String(d.date) }));
    }
    if (d.desc) {
      lines.push(t('summaryUsomField', { field: t('usomFieldDesc'), value: String(d.desc) }));
    }
    if (d.matchId && Number(d.matchId) > 0) {
      lines.push(t('summaryUsomMatchId', { id: Number(d.matchId) }));
    }
    return lines;
  }

  if (sectionId === 'usom.link') {
    const href = String(d.link || '').trim();
    if (href) {
      lines.push(t('summaryReportLink', { label: t('usomOpenShort'), link: href }));
    }
    return lines;
  }

  return lines;
}

export const usomSummaryContributor: SummaryContributor = {
  id: 'usom',
  order: 30,
  applies: (kind) => USOM_KINDS.has(String(kind)),
  sections: SECTIONS,
  contribute: (payload) => contribute(payload),
  renderSection: (id, slice, t) => renderSection(id, slice, t),
};
