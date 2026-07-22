// AbuseIPDB summary contributor — IP only.

import { peerSignals, resolveAbuseDetail } from '@/shared/scan/peer-slot-read';
import type { TranslateFn } from '../fields';
import type { PeerFactSlice, SummaryPayloadLike, SummarySectionDef } from '../types';
import type { SummaryContributor } from './registry';

const SECTIONS: SummarySectionDef[] = [
  {
    id: 'abuse.score',
    group: 'sources',
    labelKey: 'optCopySectionAbuseScore',
    appliesTo: ['ip'],
    defaultOn: { triage: true, report: true },
  },
  {
    id: 'abuse.reports',
    group: 'sources',
    labelKey: 'optCopySectionAbuseReports',
    appliesTo: ['ip'],
    defaultOn: { triage: false, report: true },
  },
  {
    id: 'abuse.categories',
    group: 'context',
    labelKey: 'optCopySectionAbuseCategories',
    appliesTo: ['ip'],
    defaultOn: { triage: false, report: true },
  },
];

function peerStatus(payload: SummaryPayloadLike): string | undefined {
  const s = payload.peerSlots?.abuse?.status;
  return typeof s === 'string' ? s : undefined;
}

function categoryLines(abuse: Record<string, unknown> | undefined): string[] {
  const rows = abuse?.categoryBreakdown;
  if (!Array.isArray(rows) || !rows.length) return [];
  return rows
    .slice()
    .sort(
      (a, b) =>
        (Number((b as { count?: number }).count) || 0) -
        (Number((a as { count?: number }).count) || 0),
    )
    .slice(0, 6)
    .map((r) => {
      const row = r as { categoryName?: string; name?: string; count?: number };
      const name = String(row.categoryName || row.name || '').trim();
      if (!name) return '';
      const count = Number(row.count) || 0;
      return count > 0 ? `${name} (${count})` : name;
    })
    .filter(Boolean);
}

function contribute(payload: SummaryPayloadLike): PeerFactSlice {
  const status = peerStatus(payload);
  if (status === 'disabled' || status === 'skipped') {
    return { status };
  }
  const abuse = resolveAbuseDetail(payload) || (payload.abuseipdb as Record<string, unknown> | undefined);
  if (abuse?.error === 'not_configured') {
    return { status: 'disabled' };
  }
  if (status === 'error' || (abuse && abuse.ok !== true && abuse.error)) {
    return { status: 'error', error: String(abuse?.error || 'abuse_error') };
  }
  if (!abuse || abuse.ok !== true) {
    return { status: status || 'pending' };
  }
  return {
    status: 'ok',
    data: {
      score: abuse.score,
      totalReports: abuse.totalReports,
      lastReportedAt: abuse.lastReportedAt || '',
      categories: categoryLines(abuse),
      abuseLink: abuse.abuseLink || '',
      threatLevelAbuse:
        payload.threatLevelAbuse || peerSignals(payload, 'abuse')?.threatLevel || '',
    },
  };
}

function renderSection(
  sectionId: string,
  slice: PeerFactSlice,
  t: TranslateFn,
): string[] {
  if (slice.status === 'disabled' || slice.status === 'skipped') {
    return [];
  }
  if (slice.status === 'error') {
    if (sectionId === 'abuse.score') {
      return [t('summaryPeerError', { peer: 'AbuseIPDB' })];
    }
    return [];
  }
  if (slice.status === 'pending' || !slice.data) {
    return [];
  }
  const d = slice.data;
  const lines: string[] = [];

  if (sectionId === 'abuse.score') {
    if (d.score != null && Number.isFinite(Number(d.score))) {
      lines.push(t('summaryAbuseScore', { score: Number(d.score) }));
      if (d.threatLevelAbuse) {
        lines.push(
          t('summaryPeerThreatLevel', {
            peer: 'AbuseIPDB',
            level: String(d.threatLevelAbuse),
          }),
        );
      }
    }
    return lines;
  }

  if (sectionId === 'abuse.reports') {
    if (d.totalReports != null && Number.isFinite(Number(d.totalReports))) {
      lines.push(t('summaryAbuseReports', { reports: Number(d.totalReports) }));
    }
    if (d.lastReportedAt) {
      lines.push(t('summaryAbuseLastReported', { time: String(d.lastReportedAt) }));
    }
    return lines;
  }

  if (sectionId === 'abuse.categories') {
    const cats = Array.isArray(d.categories) ? (d.categories as string[]) : [];
    if (cats.length) {
      lines.push(t('summaryAbuseCategories', { categories: cats.join(', ') }));
    }
    return lines;
  }

  return lines;
}

export const abuseSummaryContributor: SummaryContributor = {
  id: 'abuse',
  order: 20,
  applies: (kind) => kind === 'ip',
  sections: SECTIONS,
  contribute: (payload) => contribute(payload),
  renderSection: (id, slice, t) => renderSection(id, slice, t),
};
