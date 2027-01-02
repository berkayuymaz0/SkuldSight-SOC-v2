import { ABUSECH_SOURCES, sanitizeAbusechReportUrl } from '@/shared/integrations/abusech';
import { resolvePeerDetail } from '@/shared/scan/peer-slot-read';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';
import type { SummaryContributor } from './registry';

export const abusechSummaryContributors: SummaryContributor[] = ABUSECH_SOURCES.map(source => ({
  id: source.id, order: source.order,
  applies: kind => (source.kinds as readonly string[]).includes(kind),
  sections: [{ id: `${source.id}.status`, group: 'sources', labelKey: source.labelKey,
    appliesTo: source.kinds, defaultOn: { triage: true, report: true } }],
  contribute: payload => {
    const status = peerSlotStatus(payload, source.id);
    if (status === 'disabled' || status === 'skipped') return { status };
    if (isPeerPending(payload, source.id)) return { status: 'pending' };
    const detail = resolvePeerDetail(payload, source.id);
    if (status === 'error' || detail?.ok === false) return { status: 'error' };
    return detail ? { status: 'ok', data: detail } : { status: 'pending' };
  },
  renderSection: (_section, slice, t, _payload, ctx) => {
    if (slice.status !== 'ok' || !slice.data) return [];
    const data = slice.data;
    const lines = [t('summaryAbusechStatus', { source: source.name, status: t(data.found === true ? 'abusechMatch' : 'abusechNoDataShort') })];
    if (ctx.profile === 'triage') {
      const names = (Array.isArray(data.matches) ? data.matches : [])
        .map((match: { malware?: unknown } | null) => match?.malware)
        .filter((name): name is string => typeof name === 'string' && !!name);
      return [[lines[0], [...new Set(names)].slice(0, 3).join(', ')].filter(Boolean).join(' · ')];
    }
    if (data.found === true && Array.isArray(data.matches)) {
      for (const raw of data.matches.slice(0, 3)) {
        if (!raw || typeof raw !== 'object') continue;
        const match = raw as Record<string, unknown>;
        for (const key of ['indicator', 'malware', 'firstSeen', 'lastSeen', 'confidence'] as const) {
          const value = match[key];
          if ((typeof value === 'string' && value) || typeof value === 'number') {
            const label = { indicator: 'abusechIndicator', malware: 'abusechMalware', firstSeen: 'abusechFirstSeen', lastSeen: 'abusechLastSeen', confidence: 'abusechConfidence' }[key];
            lines.push(`${source.name} — ${t(label)}: ${String(value)}`);
          }
        }
        const link = sanitizeAbusechReportUrl(match.reportUrl, source.id);
        if (link) lines.push(t('summaryReportLink', { label: source.name, link }));
      }
    }
    return lines;
  },
}));
