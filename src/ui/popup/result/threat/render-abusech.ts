import { formatWhen } from '@/ui/popup/result/format-when';
import { t } from '@/i18n';
import { ABUSECH_SOURCES, sanitizeAbusechReportUrl, type AbusechSourceId } from '@/shared/integrations/abusech';
import { peerHasRenderableData, peerSignals, resolvePeerDetail } from '@/shared/scan/peer-slot-read';
import { resolvePeerSummaryKindForPeer } from '@/shared/scan/peer-summary';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';
import { shouldShowPeerCard } from '@/shared/scan/presentation';
import { applySafeExternalLink } from '@/ui/popup/helpers';
import type { ScanResultPayload } from '@/ui/popup/state';
import type { PeerCardRenderer } from './peer-registry';
import { peerErrorMessage } from './peer-error-message';

export function shouldShowAbusechCard(payload: ScanResultPayload, id: AbusechSourceId): boolean {
  const source = ABUSECH_SOURCES.find(source => source.id === id)!;
  return (source.kinds as readonly string[]).includes(payload.iocKind || '') && shouldShowPeerCard({
    status: peerSlotStatus(payload, id), hasData: peerHasRenderableData(payload, id), isPendingPeer: isPeerPending(payload, id),
  });
}

function field(host: HTMLElement, key: string, value: unknown): void {
  if (typeof value !== 'string' && typeof value !== 'number') return;
  if (value === '') return;
  const row = document.createElement('p');
  row.className = 'result-extra-li';
  const label = document.createElement('strong');
  label.textContent = t(key) + ': ';
  row.append(label, document.createTextNode(String(value)));
  host.appendChild(row);
}

export function renderAbusechBlock(payload: ScanResultPayload, id: AbusechSourceId, host: HTMLElement): void {
  host.replaceChildren();
  const detail = resolvePeerDetail(payload, id);
  const note = document.createElement('p');
  note.className = 'result-threat-empty';
  const pending = isPeerPending(payload, id);
  const error = peerSlotStatus(payload, id) === 'error' || detail?.ok === false;
  if (pending) {
    note.textContent = t('resultProvStatusPending');
  } else if (error) {
    note.textContent = peerErrorMessage(detail, { fallbackKey: 'errorAbusechUnavailable' });
  } else {
    note.textContent = t(detail?.found === true ? 'abusechMatch' : 'abusechNoData');
  }
  host.appendChild(note);
  // Pending/error must not paint stale matches from a prior ok detail (OTX parity).
  if (pending || error || detail?.ok !== true || !Array.isArray(detail.matches)) return;
  for (const value of detail.matches.slice(0, 10)) {
    if (!value || typeof value !== 'object') continue;
    const match = value as Record<string, unknown>;
    const section = document.createElement('div');
    section.className = 'result-usom-block';
    for (const [key, label] of [
      ['indicator', 'abusechIndicator'], ['malware', 'abusechMalware'], ['threatType', 'abusechThreatType'],
      ['confidence', 'abusechConfidence'], ['firstSeen', 'abusechFirstSeen'], ['lastSeen', 'abusechLastSeen'],
      ['status', 'abusechUrlStatus'], ['fileName', 'abusechFileName'], ['fileType', 'abusechFileType'], ['reporter', 'abusechReporter'],
    ]) field(section, label!, key === 'firstSeen' || key === 'lastSeen' ? formatWhen(match[key]) : match[key!]);
    if (Array.isArray(match.tags)) field(section, 'abusechTags', match.tags.filter(v => typeof v === 'string').join(', '));
    const href = sanitizeAbusechReportUrl(match.reportUrl, id);
    if (href) {
      const link = document.createElement('a');
      link.className = 'result-foot-link';
      link.textContent = t('resultOpenReport');
      applySafeExternalLink(link, href);
      section.appendChild(link);
    }
    host.appendChild(section);
  }
}

export const abusechCardRenderers: PeerCardRenderer[] = ABUSECH_SOURCES.map(({ id, name, order }) => ({
  id, order, shortId: name, displayTitle: () => name,
  applies: payload => shouldShowAbusechCard(payload, id),
  hasData: payload => peerHasRenderableData(payload, id),
  chipSummary: payload => {
    const kind = resolvePeerSummaryKindForPeer(payload, id);
    if (kind === 'pending') return '…';
    if (kind === 'error') return t('resultProvStatusError');
    return t(kind === 'ok' || resolvePeerDetail(payload, id)?.found === true
      ? 'abusechMatchShort'
      : 'abusechNoDataShort');
  },
  chipLevel: payload => peerSlotStatus(payload, id) === 'ok' ? peerSignals(payload, id)?.threatLevel || 'neutral' : 'neutral',
  isHostile: payload => {
    const level = peerSignals(payload, id)?.threatLevel;
    return peerSlotStatus(payload, id) === 'ok' && (level === 'malicious' || level === 'suspicious');
  },
  dominanceScore: payload => peerSignals(payload, id)?.listed === true ? 260 : null,
  buildBody: body => {
    const root = document.createElement('div');
    root.id = `result-${id}-block`;
    body.replaceChildren(root);
  },
  render: payload => {
    const host = document.getElementById(`result-${id}-block`);
    if (host) renderAbusechBlock(payload, id, host);
  },
}));
