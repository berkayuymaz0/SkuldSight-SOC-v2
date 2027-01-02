// Uyum satırı — zararlı / şüpheli / hata / bekleyen (temiz sayısı yok; all-clean cümlesi ayrı).

import { pluralKey, t, uiLocale } from '@/i18n';
import { getCatalogEntry } from '@/shared/integrations/catalog';
import { coverageGaps, isIncompleteVerdict } from '@/shared/scan/coverage';
import { hasAnyPendingPeer, isPeerPending } from '@/shared/scan/peer-status';
import { resolveVtUiField } from '@/shared/scan/peer-slot-read';
import { clearElement, openOptions } from '@/ui/popup/helpers';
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

function sourceNames(ids: readonly string[]): string {
  return ids
    .map((id) => {
      const entry = getCatalogEntry(id);
      return entry ? t(entry.displayNameKey) : id;
    })
    .join(', ');
}

/** Says which sources gave no answer although the scan is over, and how to bring them back. */
export function renderCoverageLine(payload: ScanResultPayload): void {
  const host = dom.resultCoverage;
  if (!host) {
    return;
  }
  const { expired, stopped, vtNotAsked } = coverageGaps(payload);
  const parts = [
    stopped.length ? t('coverageStopped', { sources: sourceNames(stopped) }) : '',
    expired.length ? t('coverageExpired', { sources: sourceNames(expired) }) : '',
    vtNotAsked && !hasAnyPendingPeer(payload) ? t('coverageVtNotAsked') : '',
  ].filter(Boolean);
  clearElement(host);
  host.hidden = parts.length === 0;
  if (!parts.length) {
    return;
  }
  const text = document.createElement('span');
  text.textContent = parts.join(' ');
  host.append(text);
  const fixId = expired[0] ?? (vtNotAsked ? 'vt' : undefined);
  if (fixId) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-small';
    btn.textContent = t('openSettings');
    btn.addEventListener('click', () => {
      openOptions(`integrations/${getCatalogEntry(fixId)?.optionsTabId ?? 'vt'}`);
    });
    host.append(' ', btn);
  }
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
  // A reopened history row says when it was saved, so it is not read as a fresh scan.
  const saved = payload.savedAt
    ? t('resultSavedAt', { when: new Date(payload.savedAt).toLocaleString(uiLocale()) })
    : '';
  const age =
    fresh?.days == null
      ? ''
      : fresh.days === 0
        ? t('analysisFreshnessToday')
        : t(pluralKey('analysisFreshnessDays', fresh.days), { n: fresh.days });
  const stale = age && fresh?.stale ? t('analysisFreshnessStale') : '';
  el.textContent = [saved, age, stale].filter(Boolean).join(' · ');
  el.hidden = !el.textContent;
  el.className = `result-freshness-l0${stale ? ' is-stale' : ''}`;
  if (stale) {
    el.title = stale;
  } else {
    el.removeAttribute('title');
  }
}

/** Live region metni — kind + verdict (+ pending). */
export function buildResultLiveAnnounce(payload: ScanResultPayload): string {
  const kind = String(payload.iocKind || '').toUpperCase() || '—';
  const level = normalizeUiThreatLevel(payload.threatLevel);
  const verdict =
    level === 'neutral' && isIncompleteVerdict(payload) ? t('threatIncomplete') : threatLabelFromLevel(level);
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
