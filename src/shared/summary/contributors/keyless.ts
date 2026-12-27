import {
  KEYLESS_SOURCES, keylessFacts, keylessHeadline, keylessNotes, keylessSourceUrl,
} from '@/shared/integrations/keyless';
import { resolvePeerDetail } from '@/shared/scan/peer-slot-read';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';
import type { SummaryContributor } from './registry';

export const keylessSummaryContributors: SummaryContributor[] = KEYLESS_SOURCES.map(({ id, name, labelKey, kinds, order }) => ({
  id, order,
  applies: (kind) => (kinds as readonly string[]).includes(kind),
  sections: [{ id: `${id}.status`, group: 'sources', labelKey,
    appliesTo: [...kinds], defaultOn: { triage: true, report: true } }],
  contribute: (payload) => {
    const status = peerSlotStatus(payload, id);
    if (status === 'disabled' || status === 'skipped') return { status };
    if (isPeerPending(payload, id)) return { status: 'pending' };
    const detail = resolvePeerDetail(payload, id);
    if (status === 'error' || detail?.ok === false) return { status: 'error' };
    return detail ? { status: 'ok', data: detail } : { status: 'pending' };
  },
  renderSection: (_section, slice, t, _payload, ctx) => {
    if (slice.status !== 'ok' || !slice.data) return [];
    const { data } = slice;
    const lines = [t('summaryAbusechStatus', { source: name, status: keylessHeadline(id, data, t) })];
    if (ctx.profile === 'triage') {
      return [[lines[0], ...(data.stale === true ? keylessNotes(id, data, t).slice(-1) : [])].join(' · ')];
    }
    // An old list copy weakens "not listed", so the reader must know.
    if (data.found !== true) return data.stale === true ? [...lines, ...keylessNotes(id, data, t)] : lines;
    for (const fact of keylessFacts(id, data, t)) lines.push(`${name} — ${t(fact.labelKey)}: ${fact.value}`);
    lines.push(...keylessNotes(id, data, t), t('summaryReportLink', { label: name, link: keylessSourceUrl(id, data) }));
    return lines;
  },
}));
