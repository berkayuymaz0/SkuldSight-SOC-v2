import { formatWhen } from '@/ui/popup/result/format-when';
import { t } from '@/i18n';
import { hasOtxContext, otxPulseCountText, sanitizeOtxReportUrl } from '@/shared/integrations/otx';
import { peerHasRenderableData, resolvePeerDetail } from '@/shared/scan/peer-slot-read';
import { resolvePeerSummaryKindForPeer } from '@/shared/scan/peer-summary';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';
import { shouldShowPeerCard } from '@/shared/scan/presentation';
import { applySafeExternalLink } from '@/ui/popup/helpers';
import type { ScanResultPayload } from '@/ui/popup/state';
import type { PeerCardRenderer } from './peer-registry';
import { peerErrorMessage } from './peer-error-message';

export function shouldShowOtxCard(payload: ScanResultPayload): boolean {
  return ['ip', 'domain', 'url', 'file'].includes(payload.iocKind || '') && shouldShowPeerCard({
    status: peerSlotStatus(payload, 'otx'), hasData: peerHasRenderableData(payload, 'otx'),
    isPendingPeer: isPeerPending(payload, 'otx'),
  });
}

function field(host: HTMLElement, key: string, value: unknown): void {
  if ((typeof value !== 'string' && typeof value !== 'number') || value === '') return;
  const row = document.createElement('p');
  row.className = 'result-extra-li';
  const label = document.createElement('strong');
  label.textContent = t(key) + ': ';
  row.append(label, document.createTextNode(String(value).slice(0, 1200)));
  host.appendChild(row);
}

function reportLink(host: HTMLElement, value: unknown): void {
  const href = sanitizeOtxReportUrl(value);
  if (!href) return;
  const link = document.createElement('a');
  link.className = 'result-foot-link';
  link.textContent = t('resultOpenReport');
  applySafeExternalLink(link, href);
  host.appendChild(link);
}

export function renderOtxBlock(payload: ScanResultPayload, host: HTMLElement): void {
  host.replaceChildren();
  const detail = resolvePeerDetail(payload, 'otx');
  const note = document.createElement('p');
  note.className = 'result-threat-empty';
  const pending = isPeerPending(payload, 'otx');
  const error = peerSlotStatus(payload, 'otx') === 'error' || detail?.ok === false;
  note.classList.toggle('result-otx-context', !pending && !error && hasOtxContext(detail));
  note.textContent = pending ? t('resultProvStatusPending') : error
    ? peerErrorMessage(detail, { fallbackKey: 'errorOtxUnavailable' })
    : detail?.found === true ? t('otxPulseCount', { count: otxPulseCountText(detail) }) : t('otxNoData');
  host.appendChild(note);
  if (pending || error || detail?.ok !== true) return;
  const hint = document.createElement('p');
  hint.className = 'result-threat-empty';
  hint.textContent = t('otxContextHint');
  host.appendChild(hint);
  field(host, 'abusechIndicator', detail.indicator);
  field(host, 'otxCountry', detail.country);
  field(host, 'otxAsn', detail.asn);
  if (Array.isArray(detail.validation)) field(host, 'otxValidation', detail.validation.filter(v => typeof v === 'string').slice(0, 10).join(', '));
  reportLink(host, detail.reportUrl);
  if (!Array.isArray(detail.pulses)) return;
  for (const raw of detail.pulses.slice(0, 10)) {
    if (!raw || typeof raw !== 'object') continue;
    const pulse = raw as Record<string, unknown>;
    const section = document.createElement('div');
    section.className = 'result-usom-block';
    for (const [key, label] of [
      ['name', 'otxPulse'], ['description', 'otxDescription'], ['author', 'otxAuthor'],
      ['createdAt', 'otxCreated'], ['modifiedAt', 'otxModified'],
    ]) field(section, label!, key === 'createdAt' || key === 'modifiedAt' ? formatWhen(pulse[key]) : pulse[key!]);
    if (typeof pulse.active === 'boolean') field(section, 'otxAssociation', t(pulse.active ? 'otxActive' : 'otxInactive'));
    if (Array.isArray(pulse.tags)) field(section, 'abusechTags', pulse.tags.filter(v => typeof v === 'string').slice(0, 15).join(', '));
    reportLink(section, pulse.reportUrl);
    host.appendChild(section);
  }
}

export const otxCardRenderer: PeerCardRenderer = {
  id: 'otx', order: 70, shortId: 'OTX', displayTitle: () => t('optTabOtx'),
  applies: shouldShowOtxCard, hasData: payload => peerHasRenderableData(payload, 'otx'),
  chipSummary: payload => {
    const kind = resolvePeerSummaryKindForPeer(payload, 'otx');
    if (kind === 'pending') return '…';
    if (kind === 'error') return t('resultProvStatusError');
    const detail = resolvePeerDetail(payload, 'otx');
    return kind === 'ok' || detail?.found === true
      ? t('otxPulseCount', { count: otxPulseCountText(detail) })
      : t('otxNoDataShort');
  },
  chipLevel: () => 'neutral', isHostile: () => false,
  buildBody: body => {
    const root = document.createElement('div');
    root.id = 'result-otx-block';
    body.replaceChildren(root);
  },
  render: payload => {
    document.getElementById('result-peer-cell-otx')?.classList.toggle('is-context',
      !isPeerPending(payload, 'otx') && hasOtxContext(resolvePeerDetail(payload, 'otx')));
    const host = document.getElementById('result-otx-block');
    if (host) renderOtxBlock(payload, host);
  },
};
