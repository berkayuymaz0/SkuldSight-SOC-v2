// Provenance rail — kaynak rozetleri + corroboration + peer’e jump.

import { t } from '@/i18n';
import { catalogEntriesForResultCards } from '@/shared/integrations/catalog';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';
import { resolveUsomDetail, resolveVtUiField } from '@/shared/scan/peer-slot-read';
import { clearElement } from '@/ui/popup/helpers';
import { dom } from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';

import { getPeerCardRenderer, getRegisteredPeerRenderers } from './peer-registry';
import { getMountedPeerIds, openPeerSlot } from './peer-shell';
import { normalizeUiThreatLevel, threatLabelFromLevel } from './render-context-shared';

let lastRailSignature = '';

function peerHasNoMatch(payload: ScanResultPayload, id: string): boolean {
  if (id === 'vt') {
    return resolveVtUiField(payload, 'vtNotFound') === true;
  }
  if (id === 'usom') {
    const usom = resolveUsomDetail(payload) as { ok?: boolean; listed?: boolean } | undefined;
    return usom?.ok === true && usom.listed !== true;
  }
  return false;
}

function statusTone(
  status: string | undefined,
  pending: boolean,
  noMatch: boolean,
): 'ok' | 'error' | 'pending' | 'empty' {
  if (status === 'error') return 'error';
  if (status === 'pending' || pending) return 'pending';
  if (noMatch) return 'empty';
  return 'ok';
}

function statusLabel(tone: 'ok' | 'error' | 'pending' | 'empty'): string {
  if (tone === 'error') return t('resultProvStatusError');
  if (tone === 'pending') return t('resultProvStatusPending');
  if (tone === 'empty') return t('resultProvStatusEmpty');
  return t('resultProvStatusOk');
}

function railChipSignature(
  renderers: Array<{
    id: string;
    shortId: string;
    chipLevel?: (p: ScanResultPayload) => string | undefined;
    chipSummary: (p: ScanResultPayload) => string;
    isHostile?: (p: ScanResultPayload) => boolean;
  }>,
  payload: ScanResultPayload,
): { sig: string; corroborated: boolean } {
  let hostile = 0;
  const parts: string[] = [];
  for (const r of renderers) {
    if (r.isHostile?.(payload)) {
      hostile += 1;
    }
    const status = peerSlotStatus(payload, r.id);
    const pending = isPeerPending(payload, r.id) && status !== 'disabled';
    const tone = statusTone(status, pending, peerHasNoMatch(payload, r.id));
    const level = normalizeUiThreatLevel(r.chipLevel?.(payload));
    const summary = r.chipSummary(payload);
    parts.push(`${r.id}:${tone}:${level}:${summary}`);
  }
  return { sig: parts.join('|'), corroborated: hostile >= 2 };
}

/** Catalog + mounted peer'lar için provenance chip'lerini çizer. */
export function renderProvenanceRail(payload: ScanResultPayload): void {
  const rail = dom.resultProvenanceRail;
  if (!rail) {
    return;
  }
  const mounted = new Set(getMountedPeerIds());
  if (mounted.size === 0) {
    clearProvenanceRail();
    return;
  }

  const order = catalogEntriesForResultCards().map((e) => e.id);
  const renderers = getRegisteredPeerRenderers().filter((r) => mounted.has(r.id));
  renderers.sort((a, b) => {
    const ai = order.indexOf(a.id);
    const bi = order.indexOf(b.id);
    return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
  });

  const { sig, corroborated } = railChipSignature(renderers, payload);
  if (sig === lastRailSignature && !rail.hidden) {
    rail.classList.toggle('is-corroborated', corroborated);
    return;
  }
  lastRailSignature = sig;

  clearElement(rail);
  rail.hidden = false;
  rail.classList.toggle('is-corroborated', corroborated);
  rail.setAttribute('aria-label', t('resultProvenanceAria'));

  for (const r of renderers) {
    const status = peerSlotStatus(payload, r.id);
    const pending = isPeerPending(payload, r.id) && status !== 'disabled';
    const tone = statusTone(status, pending, peerHasNoMatch(payload, r.id));
    const level = normalizeUiThreatLevel(r.chipLevel?.(payload));
    const summary = r.chipSummary(payload);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `result-prov-chip is-${tone} is-sev-${level}`;
    btn.setAttribute('role', 'listitem');
    btn.dataset.peerId = r.id;
    btn.setAttribute(
      'aria-label',
      t('resultProvChipAria', {
        peer: r.shortId,
        summary: summary || '—',
        status: statusLabel(tone),
      }),
    );
    btn.title = summary || r.shortId;

    const dot = document.createElement('span');
    dot.className = 'result-prov-dot';
    dot.setAttribute('aria-hidden', 'true');

    const idEl = document.createElement('span');
    idEl.className = 'result-prov-id';
    idEl.setAttribute('aria-hidden', 'true');
    idEl.textContent = r.shortId;

    // Rail = navigasyon; sinyal metni yalnızca aria/title’da (kapalı peer özeti inline).
    btn.appendChild(dot);
    btn.appendChild(idEl);
    btn.addEventListener('click', () => openPeerSlot(r.id));
    rail.appendChild(btn);
  }
}

export function clearProvenanceRail(): void {
  lastRailSignature = '';
  if (!dom.resultProvenanceRail) {
    return;
  }
  clearElement(dom.resultProvenanceRail);
  dom.resultProvenanceRail.hidden = true;
  dom.resultProvenanceRail.classList.remove('is-corroborated');
}

/**
 * L0 trust hint — yalnızca pending (uyum sinyali provenance rail’de).
 */
export function renderTrustHint(payload: ScanResultPayload): void {
  const el = dom.resultTrustHint;
  if (!el) {
    return;
  }
  const mounted = getMountedPeerIds();
  if (!mounted.length) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  const pending: string[] = [];
  for (const id of mounted) {
    const r = getPeerCardRenderer(id);
    if (isPeerPending(payload, id)) {
      pending.push(r?.shortId || id.toUpperCase());
    }
  }
  if (!pending.length) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  el.textContent = t('resultTrustPending', { source: pending.join(', ') });
}

/** L0 freshness (VT analysis age) + stale görünür uyarı. */
export function renderL0Freshness(payload: ScanResultPayload): void {
  const el = dom.resultFreshnessL0;
  if (!el) {
    return;
  }
  const fresh = resolveVtUiField<ScanResultPayload['analysisFreshness']>(
    payload,
    'analysisFreshness',
  );
  if (!fresh || fresh.days == null) {
    el.hidden = true;
    el.textContent = '';
    el.className = 'result-freshness-l0';
    el.removeAttribute('title');
    return;
  }
  el.hidden = false;
  const age =
    fresh.days === 0 ? t('analysisFreshnessToday') : t('analysisFreshnessDays', { n: fresh.days });
  el.className = `result-freshness-l0${fresh.stale ? ' is-stale' : ''}`;
  if (fresh.stale) {
    el.textContent = `${age} · ${t('analysisFreshnessStale')}`;
    el.title = t('analysisFreshnessStale');
  } else {
    el.textContent = age;
    el.removeAttribute('title');
  }
}

/** Live region metni — kind + verdict (+ pending). */
export function buildResultLiveAnnounce(payload: ScanResultPayload): string {
  const kind = String(payload.iocKind || '').toUpperCase() || '—';
  const verdict = threatLabelFromLevel(normalizeUiThreatLevel(payload.threatLevel));
  const pending: string[] = [];
  for (const id of getMountedPeerIds()) {
    const r = getPeerCardRenderer(id);
    if (isPeerPending(payload, id)) {
      pending.push(r?.shortId || id.toUpperCase());
    }
  }
  if (pending.length) {
    return t('resultScanLoadedPending', {
      kind,
      verdict,
      pending: pending.join(', '),
    });
  }
  return t('resultScanLoadedDetail', { kind, verdict });
}
