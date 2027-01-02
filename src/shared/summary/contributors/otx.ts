import { otxPulseCountText, sanitizeOtxReportUrl } from '@/shared/integrations/otx';
import { resolvePeerDetail } from '@/shared/scan/peer-slot-read';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';
import type { SummaryContributor } from './registry';

export const otxSummaryContributor: SummaryContributor = {
  id: 'otx', order: 70, applies: kind => ['ip', 'domain', 'url', 'file'].includes(kind),
  sections: [{ id: 'otx.context', group: 'sources', labelKey: 'optTabOtx',
    appliesTo: ['ip', 'domain', 'url', 'file'], defaultOn: { triage: true, report: true } }],
  contribute: payload => {
    const status = peerSlotStatus(payload, 'otx');
    if (status === 'disabled' || status === 'skipped') return { status };
    if (isPeerPending(payload, 'otx')) return { status: 'pending' };
    const detail = resolvePeerDetail(payload, 'otx');
    if (status === 'error' || detail?.ok === false) return { status: 'error' };
    return detail ? { status: 'ok', data: detail } : { status: 'pending' };
  },
  renderSection: (_section, slice, t, _payload, ctx) => {
    if (slice.status !== 'ok' || !slice.data) return [];
    const data = slice.data;
    const detail = data.found === true ? t('otxPulseCount', { count: otxPulseCountText(data) }) : t('otxNoDataShort');
    const lines = [t('otxSummaryHeader', { detail })];
    if (ctx.profile === 'triage') return lines;
    if (data.found === true) lines.push(t('otxContextHint'));
    if (Array.isArray(data.pulses)) for (const raw of data.pulses.slice(0, 3)) {
      if (!raw || typeof raw !== 'object') continue;
      const pulse = raw as Record<string, unknown>;
      if (typeof pulse.name === 'string') lines.push(t('otxSummaryPulse', { name: pulse.name.slice(0, 200) }));
      const link = sanitizeOtxReportUrl(pulse.reportUrl);
      if (link) lines.push(t('summaryReportLink', { label: t('otxPulse'), link }));
    }
    const link = sanitizeOtxReportUrl(data.reportUrl);
    if (link) lines.push(t('summaryReportLink', { label: t('optTabOtx'), link }));
    return lines;
  },
};
