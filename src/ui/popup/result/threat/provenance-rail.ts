// Uyum satırı — zararlı / şüpheli / hata / bekleyen (temiz sayısı yok; all-clean cümlesi ayrı).

import { t } from '@/i18n';
import { isPeerPending } from '@/shared/scan/peer-status';
import { resolveVtUiField } from '@/shared/scan/peer-slot-read';
import { clearElement } from '@/ui/popup/helpers';
import { dom } from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';

import { getPeerCardRenderer } from './peer-registry';
import { getMountedPeerIds, getPeerGridGroupsForPayload } from './peer-shell';
import { normalizeUiThreatLevel, threatLabelFromLevel } from './render-context-shared';

let lastRailSignature = '';

function buildAgreementText(payload: ScanResultPayload): {
  text: string;
  sig: string;
  corroborated: boolean;
  allClean: boolean;
} | null {
  const mounted = getMountedPeerIds();
  if (!mounted.length) {
    return null;
  }
  const groups = getPeerGridGroupsForPayload(payload);
  const {
    maliciousCount,
    suspiciousCount,
    errorCount,
    pendingCount,
    allClean,
  } = groups;
  const total = groups.visible.length;
  if (total === 0) {
    return null;
  }

  const sig = `m${maliciousCount}|s${suspiciousCount}|e${errorCount}|p${pendingCount}|t${total}|ac${allClean ? 1 : 0}`;
  const corroborated = maliciousCount + suspiciousCount >= 2;

  // Hero CLEAN covers all-clean; hide agreement rail.
  if (allClean) {
    return null;
  }

  const parts: string[] = [];
  if (maliciousCount > 0) {
    parts.push(t('resultAgreementMalicious', { n: maliciousCount }));
  }
  if (suspiciousCount > 0) {
    parts.push(t('resultAgreementSuspicious', { n: suspiciousCount }));
  }
  if (errorCount > 0) {
    parts.push(t('resultAgreementError', { n: errorCount }));
  }
  if (pendingCount > 0) {
    parts.push(t('resultAgreementPending', { n: pendingCount }));
  }
  if (!parts.length) {
    return null;
  }
  return {
    text: parts.join(' · '),
    sig,
    corroborated,
    allClean: false,
  };
}

/** Kaynak uyum cümlesini çizer. */
export function renderProvenanceRail(payload: ScanResultPayload): void {
  const rail = dom.resultProvenanceRail;
  if (!rail) {
    return;
  }
  const agreement = buildAgreementText(payload);
  if (!agreement) {
    clearProvenanceRail();
    return;
  }

  if (agreement.sig === lastRailSignature && !rail.hidden && rail.textContent === agreement.text) {
    rail.classList.toggle('is-corroborated', agreement.corroborated);
    rail.classList.toggle('is-all-clean', agreement.allClean);
    return;
  }
  lastRailSignature = agreement.sig;

  clearElement(rail);
  rail.hidden = false;
  rail.classList.toggle('is-corroborated', agreement.corroborated);
  rail.classList.toggle('is-all-clean', agreement.allClean);
  rail.setAttribute('aria-label', t('resultProvenanceAria'));
  rail.removeAttribute('role');

  const line = document.createElement('p');
  line.className = 'result-agreement-line';
  line.textContent = agreement.text;
  rail.appendChild(line);
}

export function clearProvenanceRail(): void {
  lastRailSignature = '';
  if (!dom.resultProvenanceRail) {
    return;
  }
  clearElement(dom.resultProvenanceRail);
  dom.resultProvenanceRail.hidden = true;
  dom.resultProvenanceRail.classList.remove('is-corroborated', 'is-all-clean');
}

/** L0 trust hint — kaldırıldı; uyum satırı kapsar. */
export function renderTrustHint(_payload: ScanResultPayload): void {
  const el = dom.resultTrustHint;
  if (!el) {
    return;
  }
  el.hidden = true;
  el.textContent = '';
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
