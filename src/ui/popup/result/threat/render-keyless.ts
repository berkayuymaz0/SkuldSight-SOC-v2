import { t } from '@/i18n';
import {
  KEYLESS_SOURCES, keylessChip, keylessFacts, keylessHeadline, keylessNotes, keylessSourceUrl, layer3Tone, type KeylessSourceId,
} from '@/shared/integrations/keyless';
import { peerHasRenderableData, peerSignals, resolvePeerDetail } from '@/shared/scan/peer-slot-read';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';
import { shouldShowPeerCard } from '@/shared/scan/presentation';
import { applySafeExternalLink } from '@/ui/popup/helpers';
import type { ScanResultPayload } from '@/ui/popup/state';
import type { PeerCardRenderer } from './peer-registry';
import { peerErrorMessage } from './peer-error-message';

type CardState = 'pending' | 'error' | 'ok';

function cardState(payload: ScanResultPayload, id: KeylessSourceId): CardState {
  if (isPeerPending(payload, id)) return 'pending';
  return peerSlotStatus(payload, id) === 'error' || resolvePeerDetail(payload, id)?.ok === false ? 'error' : 'ok';
}

/** Data to read, but no opinion about the indicator. */
function isContextOnly(payload: ScanResultPayload, id: KeylessSourceId): boolean {
  return cardState(payload, id) === 'ok' && resolvePeerDetail(payload, id)?.found === true &&
    peerSignals(payload, id)?.threatLevel !== 'suspicious';
}

function paragraph(host: HTMLElement, className: string, text: string): HTMLElement {
  const node = document.createElement('p');
  node.className = className;
  node.textContent = text;
  host.appendChild(node);
  return node;
}

export function renderKeylessBlock(payload: ScanResultPayload, id: KeylessSourceId, host: HTMLElement): void {
  host.replaceChildren();
  const detail = resolvePeerDetail(payload, id);
  const state = cardState(payload, id);
  if (state !== 'ok') {
    paragraph(host, 'result-threat-empty', state === 'pending'
      ? t('resultProvStatusPending')
      : peerErrorMessage(detail, { fallbackKey: 'errorKeylessUnavailable' }));
    return;
  }
  const headline = paragraph(host, 'result-threat-empty', keylessHeadline(id, detail, t));
  if (id === 'layer3intel') headline.dataset.scoreTone = layer3Tone(detail);
  else headline.classList.toggle('result-otx-context', isContextOnly(payload, id));
  for (const { labelKey, value } of keylessFacts(id, detail, t)) {
    const row = paragraph(host, 'result-extra-li', '');
    const label = document.createElement('strong');
    label.textContent = `${t(labelKey)}: `;
    row.append(label, document.createTextNode(value));
    if (id === 'layer3intel' && labelKey === 'layer3Verdict') row.dataset.scoreTone = layer3Tone(detail);
  }
  for (const note of keylessNotes(id, detail, t)) paragraph(host, 'result-threat-empty', note);
  const link = document.createElement('a');
  link.className = 'result-foot-link';
  link.textContent = t('keylessOpenSource');
  applySafeExternalLink(link, keylessSourceUrl(id, detail));
  host.appendChild(link);
}

export const keylessCardRenderers: PeerCardRenderer[] = KEYLESS_SOURCES.map(({ id, name, shortName, kinds, order }) => ({
  id, order, shortId: shortName, displayTitle: () => name,
  applies: (payload) => (kinds as readonly string[]).includes(payload.iocKind || '') && shouldShowPeerCard({
    status: peerSlotStatus(payload, id),
    hasData: peerHasRenderableData(payload, id),
    isPendingPeer: isPeerPending(payload, id),
  }),
  hasData: (payload) => peerHasRenderableData(payload, id),
  chipSummary: (payload) => {
    const state = cardState(payload, id);
    if (state === 'pending') return '…';
    return state === 'error' ? t('resultProvStatusError') : keylessChip(id, resolvePeerDetail(payload, id), t);
  },
  chipLevel: (payload) =>
    cardState(payload, id) === 'ok' && peerSignals(payload, id)?.threatLevel === 'suspicious' ? 'suspicious' : 'neutral',
  syncVisibility: (payload) => {
    if (id !== 'layer3intel') return;
    const cell = document.getElementById('result-peer-cell-layer3intel');
    if (cell) cell.dataset.scoreTone = cardState(payload, id) === 'ok' ? layer3Tone(resolvePeerDetail(payload, id)) : '';
  },
  isHostile: (payload) => cardState(payload, id) === 'ok' && peerSignals(payload, id)?.threatLevel === 'suspicious',
  buildBody: (body) => {
    const root = document.createElement('div');
    root.id = `result-${id}-block`;
    body.replaceChildren(root);
  },
  render: (payload) => {
    document.getElementById(`result-peer-cell-${id}`)?.classList.toggle('is-context', isContextOnly(payload, id));
    const host = document.getElementById(`result-${id}-block`);
    if (host) renderKeylessBlock(payload, id, host);
  },
}));
