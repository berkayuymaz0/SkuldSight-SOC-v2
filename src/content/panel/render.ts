// Sayfa içi IoC detay paneli — DOM API render (XSS-safe textContent / güvenli linkler).

import { resolveErrorMessage } from '@/i18n';

import { renderCopySummary } from '@/shared/summary';
import { engineTotals } from '@/shared/summary/engine-totals';
import { payloadToBadgeRisk, type BadgeRisk } from '@/shared/ioc';
import {
  resolveAbuseDetail,
  resolveUsomDetail,
  resolveVtDetails,
  resolveVtStats,
  resolveVtUiField,
  getPeerSlot,
  peerSignals,
  resolvePeerDetail,
} from '@/shared/scan/peer-slot-read';
import { catalogEntriesForResultCards } from '@/shared/integrations/catalog';
import { usomThreatFromLookup } from '@/shared/feeds/usom-address';
import { hasOtxContext } from '@/shared/integrations/otx';
import {
  genericPeerSummaryI18nKey,
  resolvePeerSummaryKindForPeer,
} from '@/shared/scan/peer-summary';
import { hasAnyPendingPeer, peerSlotStatus } from '@/shared/scan/peer-status';
import { abuseThreatFromScore } from '@/shared/threat-level';
import { ct } from '@/content/page-ioc';
import { cs, type ContentIocKind, type ContentScanResult } from '@/content/state';

function peerToneClass(
  ...tones: Array<'is-mal' | 'is-susp' | 'is-clean' | 'is-context' | 'is-error' | 'is-pending' | 'is-note' | ''>
): string {
  const parts = tones.filter(Boolean);
  return parts.length ? ` ${parts.join(' ')}` : '';
}

/** AbuseIPDB rapor linkini yalnızca güvenilir https://www.abuseipdb.com/check/ URL'lerine izin vererek doğrular. */
function sanitizeAbuseReportUrl(rawUrl: unknown): string {
  const href = String(rawUrl ?? '').trim();
  if (!href) {
    return '';
  }
  try {
    const parsed = new URL(href);
    if (parsed.protocol !== 'https:') {
      return '';
    }
    if (parsed.hostname !== 'www.abuseipdb.com') {
      return '';
    }
    if (!parsed.pathname.startsWith('/check/')) {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

/** VirusTotal permalink'ini yalnızca https://www.virustotal.com alan adına kısıtlar. */
function sanitizePermalink(url: unknown): string {
  const href = String(url ?? '').trim();
  if (!href) {
    return '';
  }
  try {
    const parsed = new URL(href);
    if (parsed.protocol !== 'https:') {
      return '';
    }
    if (parsed.hostname !== 'www.virustotal.com') {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text != null) {
    node.textContent = text;
  }
  return node;
}

export function clearPanel(panel: HTMLElement): void {
  for (const child of Array.from(panel.childNodes)) {
    if (
      child instanceof Element &&
      child.matches('[data-vt-panel-resize="1"]')
    ) {
      continue;
    }
    child.remove();
  }
}

function createCloseButton(): HTMLButtonElement {
  const closeBtn = el('button', 'vt-domain-panel-close', '✕');
  closeBtn.type = 'button';
  closeBtn.setAttribute('data-vt-close', '1');
  closeBtn.setAttribute('aria-label', ct('panelClose'));
  return closeBtn;
}

/** Loading / error: compact IoC title + close inside the shared hero chrome. */
function appendPanelHead(panel: HTMLElement, domain: string): void {
  const hero = el('div', 'vt-panel-hero is-neutral');
  const main = el('div', 'vt-panel-hero-main');
  main.appendChild(el('strong', 'vt-domain-panel-domain', domain));
  hero.appendChild(main);
  const trail = el('div', 'vt-panel-hero-trail');
  trail.appendChild(createCloseButton());
  hero.appendChild(trail);
  panel.appendChild(hero);
}

function verdictLabelForRisk(risk: BadgeRisk): string {
  if (risk === 'malicious') {
    return ct('panelVerdictMalicious');
  }
  if (risk === 'suspicious') {
    return ct('panelVerdictSuspicious');
  }
  if (risk === 'clean') {
    return ct('panelVerdictClean');
  }
  return ct('panelVerdictUnknown');
}

/** Meaningful VT severity only — hide NONE/UNKNOWN so they don't contradict the verdict. */
function resolveSeverityChip(res: ContentScanResult): string {
  const threatSeverity = resolveVtUiField<{ level?: string }>(res, 'threatSeverity');
  if (!threatSeverity?.level) {
    return '';
  }
  const short = String(threatSeverity.level).replace(/^SEVERITY_/i, '').toUpperCase();
  if (!short || short === 'NONE' || short === 'UNKNOWN') {
    return '';
  }
  const compactKey = `panelSeverity_${short}`;
  const compact = ct(compactKey);
  if (compact !== compactKey) {
    return compact;
  }
  const fullKey = `vtSeverity_${short}`;
  const full = ct(fullKey);
  return full !== fullKey ? full : short;
}

const PANEL_THREAT_LABEL_MAX = 28;

/** Unified IoC title + verdict block (single compact row). */
function appendResultHero(
  panel: HTMLElement,
  label: string,
  res: ContentScanResult,
  detectionRatio: string,
  isPartial: boolean,
): void {
  const risk = payloadToBadgeRisk(res);
  const hero = el(
    'div',
    `vt-panel-hero vt-panel-verdict is-${risk}${isPartial ? ' is-partial' : ''}`,
  );

  const main = el('div', 'vt-panel-hero-main');
  main.appendChild(el('strong', 'vt-domain-panel-domain', label));
  main.appendChild(el('span', 'vt-panel-verdict-label', verdictLabelForRisk(risk)));

  const threatContext = resolveVtUiField<{ suggestedLabel?: string }>(res, 'threatContext');
  const threatLabel = threatContext?.suggestedLabel
    ? String(threatContext.suggestedLabel).slice(0, PANEL_THREAT_LABEL_MAX)
    : '';
  if (threatLabel) {
    main.appendChild(el('span', 'vt-panel-verdict-tag', threatLabel));
  }
  const severityChip = resolveSeverityChip(res);
  if (severityChip) {
    main.appendChild(el('span', 'vt-panel-verdict-sev', severityChip));
  }
  if (isPartial) {
    main.appendChild(el('span', 'vt-panel-verdict-updating', ct('panelVerdictUpdating')));
  }
  hero.appendChild(main);

  const trail = el('div', 'vt-panel-hero-trail');
  if (detectionRatio !== '—') {
    const ratio = el('span', 'vt-panel-verdict-ratio', detectionRatio);
    ratio.title = ct('domainBadgeDetectionRatio');
    trail.appendChild(ratio);
  }
  trail.appendChild(createCloseButton());
  hero.appendChild(trail);
  panel.appendChild(hero);
}

/** Tarama devam ederken panelde yükleme durumu gösterir. */
export function renderPanelLoading(panel: HTMLElement, domain: string): void {
  panel.removeAttribute(PANEL_RESULT_SIG_ATTR);
  clearPanel(panel);
  appendPanelHead(panel, domain);
  panel.appendChild(el('div', 'vt-domain-panel-status', ct('domainBadgeScanning')));
  const progress = el('div', 'vt-panel-progress');
  progress.setAttribute('aria-hidden', 'true');
  progress.appendChild(el('div', 'vt-panel-progress-bar'));
  panel.appendChild(progress);
  const skel = el('div', 'vt-panel-skeleton');
  skel.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 3; i++) {
    skel.appendChild(el('div', 'vt-panel-skeleton-line'));
  }
  panel.appendChild(skel);
}

/** Tarama başarısız olduğunda panelde hata mesajı gösterir. */
export function renderPanelError(panel: HTMLElement, domain: string, error: unknown): void {
  const msg = resolveErrorMessage(
    typeof error === 'object' && error !== null
      ? (error as { errorKey?: string; errorVars?: Record<string, string | number>; error?: string })
      : { error: String(error || ct('domainBadgeScanFailed')) },
  );
  panel.removeAttribute(PANEL_RESULT_SIG_ATTR);
  clearPanel(panel);
  appendPanelHead(panel, domain);
  const status = el('div', 'vt-domain-panel-status is-error', String(msg).slice(0, 180));
  panel.appendChild(status);
}

function panelMetaValueEmpty(value: unknown): boolean {
  const v = String(value ?? '').trim();
  return !v || v === '—' || v === '-';
}

function formatPanelDateShort(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw || raw === '—') {
    return '';
  }
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1]! : raw.length > 16 ? raw.slice(0, 16) + '…' : raw;
}

function appendFact(host: HTMLElement, label: string, value: unknown): void {
  const key = String(label ?? '').trim();
  if (!key || panelMetaValueEmpty(value)) {
    return;
  }
  const fact = el('div', 'vt-panel-fact');
  fact.appendChild(el('span', 'vt-panel-fact-k', key));
  fact.appendChild(el('span', 'vt-panel-fact-v', String(value)));
  host.appendChild(fact);
}

function appendAbuseSection(host: HTMLElement, res: ContentScanResult): void {
  const slotStatus = peerSlotStatus(res, 'abuse');
  if (slotStatus === 'disabled' || slotStatus === 'skipped') {
    return;
  }
  const kind = resolvePeerSummaryKindForPeer(res, 'abuse');
  if (kind === 'pending') {
    host.appendChild(
      el(
        'div',
        `vt-panel-peer vt-panel-abuse-compact${peerToneClass('is-pending', 'is-note')}`,
        ct('abuseChecking'),
      ),
    );
    return;
  }
  const abuse = resolveAbuseDetail(res) as
    | {
        ok?: boolean;
        score?: number;
        totalReports?: number;
        categoryBreakdown?: Array<{ categoryId?: unknown; categoryName?: string; count?: number }>;
        error?: string;
        abuseLink?: string;
      }
    | undefined;
  if (!abuse || abuse.ok !== true) {
    if (abuse && abuse.error === 'not_configured') {
      host.appendChild(
        el(
          'div',
          `vt-panel-peer vt-panel-abuse-compact${peerToneClass('is-note')}`,
          ct('abuseNotConfigured'),
        ),
      );
      return;
    }
    if (kind === 'error' || slotStatus === 'error' || (abuse && abuse.ok === false)) {
      const abuseSlot = res.peerSlots?.abuse;
      const msg = resolveErrorMessage({
        errorKey: (abuse as { errorKey?: string } | undefined)?.errorKey || abuseSlot?.errorKey,
        error: abuse?.error || abuseSlot?.error,
        errorVars:
          (abuse as { errorVars?: Record<string, string | number> } | undefined)?.errorVars ||
          abuseSlot?.errorVars,
      });
      host.appendChild(
        el(
          'div',
          `vt-panel-peer vt-panel-abuse-compact${peerToneClass('is-error', 'is-note')}`,
          msg || ct('abuseLookupFailed'),
        ),
      );
    }
    return;
  }
  const parts: string[] = [];
  if (abuse.score != null && isFinite(abuse.score)) {
    parts.push(String(abuse.score));
  }
  if (abuse.totalReports != null) {
    parts.push(String(abuse.totalReports));
  }
  let summary = '';
  if (parts.length === 2) {
    summary = ct('panelAbuseCompact', { score: parts[0]!, reports: parts[1]! });
  } else if (parts.length === 1 && abuse.score != null) {
    summary = parts[0]! + '/100';
  }
  const cats = Array.isArray(abuse.categoryBreakdown)
    ? abuse.categoryBreakdown.slice(0, 2)
    : [];
  let catLine = '';
  if (cats.length) {
    catLine = cats
      .map((c) => {
        return (
          '#' +
          String(c.categoryId) +
          ' ' +
          String(c.categoryName || '').slice(0, 18) +
          ' (' +
          String(c.count) +
          ')'
        );
      })
      .join(' · ');
  }
  const level = abuseThreatFromScore(abuse.score);
  const tone =
    level === 'malicious'
      ? peerToneClass('is-mal')
      : level === 'suspicious'
        ? peerToneClass('is-susp')
        : level === 'clean'
          ? peerToneClass('is-clean')
          : '';
  const block = el('div', `vt-panel-peer vt-panel-abuse-compact${tone}`);
  block.appendChild(el('span', 'vt-panel-peer-tag vt-panel-abuse-tag', 'ABU'));
  if (summary) {
    block.appendChild(el('span', 'vt-panel-abuse-sum', summary));
  }
  if (catLine) {
    block.appendChild(el('span', 'vt-panel-abuse-cats', catLine));
  }
  host.appendChild(block);
}

function appendUsomSection(host: HTMLElement, res: ContentScanResult): void {
  const slotStatus = peerSlotStatus(res, 'usom');
  if (slotStatus === 'disabled' || slotStatus === 'skipped') {
    return;
  }
  // Pending wins over any stale flat/error detail so timeout text cannot flash mid-stream.
  if (resolvePeerSummaryKindForPeer(res, 'usom') === 'pending') {
    host.appendChild(
      el(
        'div',
        `vt-panel-peer vt-panel-peer-compact${peerToneClass('is-pending', 'is-note')}`,
        ct('usomChecking'),
      ),
    );
    return;
  }
  const usom = resolveUsomDetail(res) as
    | { ok?: boolean; listed?: boolean; error?: string; errorKey?: string }
    | undefined;
  const usomSlot = res.peerSlots?.usom;
  if (!usom) {
    if (slotStatus === 'error') {
      const msg = resolveErrorMessage({
        errorKey: usomSlot?.errorKey,
        error: usomSlot?.error,
        errorVars: usomSlot?.errorVars,
      });
      host.appendChild(
        el(
          'div',
          `vt-panel-peer vt-panel-peer-compact${peerToneClass('is-error', 'is-note')}`,
          msg || ct('usomLookupFailed'),
        ),
      );
    }
    return;
  }
  if (usom.ok === false) {
    const msg = resolveErrorMessage({
      errorKey: usom.errorKey || usomSlot?.errorKey,
      error: usom.error,
      errorVars: usomSlot?.errorVars,
    });
    host.appendChild(
      el(
        'div',
        `vt-panel-peer vt-panel-peer-compact${peerToneClass('is-error', 'is-note')}`,
        msg || ct('usomLookupFailed'),
      ),
    );
    return;
  }
  const line =
    usom.listed === true
      ? ct('usomListedShort')
      : usom.listed === false
        ? ct('usomNotListedShort')
        : ct('usomLookupPending');
  const level = usomThreatFromLookup(usom);
  const tone = level === 'malicious' ? peerToneClass('is-mal') : '';
  const block = el('div', `vt-panel-peer vt-panel-peer-compact${tone}`);
  block.appendChild(el('span', 'vt-panel-peer-tag', 'USOM'));
  block.appendChild(el('span', 'vt-panel-abuse-sum', line));
  host.appendChild(block);
}

function appendExternalLink(
  host: HTMLElement,
  className: string,
  href: string,
  label: string,
): void {
  const a = el('a', className, label);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  host.appendChild(a);
}

/** Show the independent sources behind the aggregate verdict, including non-VT matches. */
function appendAdditionalPeerSections(host: HTMLElement, res: ContentScanResult): void {
  for (const entry of catalogEntriesForResultCards()) {
    if (['vt', 'abuse', 'usom'].includes(entry.id)) continue;
    const status = peerSlotStatus(res, entry.id);
    if (!status || status === 'disabled' || status === 'skipped') continue;
    const kind = resolvePeerSummaryKindForPeer(res, entry.id);
    const detail = resolvePeerDetail(res, entry.id);
    let text: string;
    let tone = '';
    const genericKey = genericPeerSummaryI18nKey(kind);
    if (genericKey === 'resultProvStatusPending') {
      text = ct('resultProvStatusPending');
      tone = peerToneClass('is-pending', 'is-note');
    } else if (kind === 'error' || genericKey === 'resultProvStatusError') {
      text = resolveErrorMessage(getPeerSlot(res, entry.id) || {}) || ct('resultProvStatusError');
      tone = peerToneClass('is-error', 'is-note');
    } else {
      const risk = payloadToBadgeRisk({ ok: true, threatLevel: peerSignals(res, entry.id)?.threatLevel });
      tone =
        entry.id === 'otx'
          ? hasOtxContext(detail)
            ? peerToneClass('is-context')
            : ''
          : risk === 'malicious'
            ? peerToneClass('is-mal')
            : risk === 'suspicious'
              ? peerToneClass('is-susp')
              : risk === 'clean'
                ? peerToneClass('is-clean')
                : '';
      text = entry.id === 'urlscan'
        ? ct(detail?.found !== true ? 'urlscanNoDataShort' : detail.classification === 'malicious'
          ? 'urlscanClassificationMalicious' : detail.classification === 'legitimate'
            ? 'urlscanClassificationLegitimate' : 'urlscanClassificationUnknown')
        : entry.id === 'otx'
          ? detail?.found === true ? ct('otxPulseCount', { count: Number(detail.pulseCount) || 0 }) : ct('otxNoDataShort')
          : ct(detail?.found === true ? 'abusechMatchShort' : 'abusechNoDataShort');
    }
    const block = el('div', `vt-panel-peer vt-panel-peer-compact${tone}`);
    block.appendChild(el('span', 'vt-panel-peer-tag', ct(entry.displayNameKey)));
    block.appendChild(el('span', 'vt-panel-abuse-sum', text));
    host.appendChild(block);
  }
}

const PANEL_RESULT_SIG_ATTR = 'data-vt-panel-result-sig';

/** Cheap signature so identical mid-stream payloads skip DOM rebuild. */
export function panelResultSignature(
  label: string,
  res: ContentScanResult,
  iocKind: ContentIocKind,
): string {
  const s = resolveVtStats(res) ?? {};
  const parts: string[] = [
    label,
    iocKind,
    String(res.threatLevel ?? ''),
    String(s.malicious ?? ''),
    String(s.suspicious ?? ''),
    String(s.harmless ?? ''),
    String(s.undetected ?? ''),
    resolveVtUiField(res, 'vtNotFound') === true ? '1' : '0',
    hasAnyPendingPeer(res) ? '1' : '0',
  ];
  const permalink = String(
    resolveVtUiField<string>(res, 'permalink') ?? res.permalink ?? '',
  );
  const threatContext = resolveVtUiField<{ suggestedLabel?: string }>(res, 'threatContext');
  const threatSeverity = resolveVtUiField<{ level?: string }>(res, 'threatSeverity');
  const freshness = resolveVtUiField<{ days?: number; stale?: boolean }>(
    res,
    'analysisFreshness',
  );
  parts.push(
    permalink,
    String(threatContext?.suggestedLabel ?? ''),
    String(threatSeverity?.level ?? ''),
    String(resolveVtUiField(res, 'reputation') ?? ''),
    String(freshness?.days ?? ''),
    freshness?.stale === true ? '1' : '0',
  );
  const pushPeerDigest = (
    id: string,
    status: string,
    threat: string,
    detail: Record<string, unknown> | null | undefined,
    errorKey = '',
  ) => {
    parts.push(
      id,
      status,
      threat,
      errorKey,
      String(detail?.found ?? ''),
      String(detail?.score ?? detail?.abuseConfidenceScore ?? ''),
      String(detail?.listed ?? ''),
      String(detail?.pulseCount ?? ''),
      String(detail?.classification ?? ''),
      String(Array.isArray(detail?.categoryBreakdown) ? detail.categoryBreakdown.length : ''),
    );
  };
  const cards = res.presentation?.cards;
  if (Array.isArray(cards) && cards.length > 0) {
    const sorted = [...cards].sort((a, b) => String(a.id).localeCompare(String(b.id)));
    for (const card of sorted) {
      const id = String(card.id || '');
      if (!id) continue;
      const detail = resolvePeerDetail(res, id) as Record<string, unknown> | null | undefined;
      pushPeerDigest(
        id,
        String(card.status ?? peerSlotStatus(res, id) ?? ''),
        String(
          (card.signals as { threatLevel?: string } | undefined)?.threatLevel ??
            peerSignals(res, id)?.threatLevel ??
            '',
        ),
        detail,
        String(card.errorKey ?? ''),
      );
    }
  }
  const slots = res.peerSlots;
  if (slots && typeof slots === 'object') {
    const ids = Object.keys(slots).sort();
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]!;
      const detail = resolvePeerDetail(res, id) as Record<string, unknown> | null | undefined;
      pushPeerDigest(
        `slot:${id}`,
        String(peerSlotStatus(res, id) ?? ''),
        String(peerSignals(res, id)?.threatLevel ?? ''),
        detail,
        String(slots[id]?.errorKey ?? ''),
      );
    }
  }
  return parts.join('\u001f');
}

/** Başarılı VT tarama sonucunu panel DOM'una yazar. */
export function renderPanelResult(
  panel: HTMLElement,
  label: string,
  res: ContentScanResult,
  iocKind: ContentIocKind,
): void {
  const sig = panelResultSignature(label, res, iocKind);
  if (panel.getAttribute(PANEL_RESULT_SIG_ATTR) === sig) {
    return;
  }
  panel.setAttribute(PANEL_RESULT_SIG_ATTR, sig);
  clearPanel(panel);
  const s = resolveVtStats(res) ?? {};
  const permalink = sanitizePermalink(
    resolveVtUiField<string>(res, 'permalink') ?? res.permalink ?? '',
  );
  const vtNotFound = resolveVtUiField(res, 'vtNotFound') === true;
  const { sum: totalEngines, detected } = engineTotals(s);
  const detectionRatio = vtNotFound
    ? ct('resultVtNotFoundShort')
    : totalEngines > 0
      ? detected + ' / ' + totalEngines
      : '—';
  const isPartial = hasAnyPendingPeer(res);

  appendResultHero(panel, label, res, detectionRatio, isPartial);

  if (vtNotFound) {
    panel.appendChild(
      el(
        'div',
        'vt-domain-panel-status is-note',
        ct('resultVtNotFound', {
          kind: String(resolveVtUiField(res, 'vtNotFoundKind') || iocKind || ''),
        }),
      ),
    );
  } else if (totalEngines > 0) {
    const metrics = el('div', 'vt-domain-panel-metrics');
    const mal = el('span', `vt-domain-panel-chip${Number(s.malicious) > 0 ? ' is-mal' : ''}`, ct('domainBadgeMalShort') + ' ');
    mal.appendChild(el('strong', undefined, String(s.malicious || 0)));
    const susp = el('span', `vt-domain-panel-chip${Number(s.suspicious) > 0 ? ' is-susp' : ''}`, ct('domainBadgeSuspShort') + ' ');
    susp.appendChild(el('strong', undefined, String(s.suspicious || 0)));
    const und = el('span', 'vt-domain-panel-chip is-und', ct('domainBadgeUndShort') + ' ');
    und.appendChild(el('strong', undefined, String(s.undetected || 0)));
    metrics.appendChild(mal);
    metrics.appendChild(susp);
    metrics.appendChild(und);
    panel.appendChild(metrics);
  } else {
    const status = peerSlotStatus(res, 'vt');
    if (status === 'pending' || status === 'error' || status === 'ok') {
      const message = status === 'pending' ? ct('resultProvStatusPending')
        : status === 'error' ? resolveErrorMessage(getPeerSlot(res, 'vt') || {})
          : ct('resultVtNoStats');
      panel.appendChild(
        el('div', 'vt-domain-panel-status is-note', `${ct('optTabVt')}: ${message}`),
      );
    }
  }

  const details = resolveVtDetails(res) || [];
  let creationDate = '—';
  let lastAnalysis = '—';
  for (let i = 0; i < details.length; i++) {
    const row = details[i];
    if (!row) {
      continue;
    }
    if (row.id === 'detailCreationDate' && row.value) {
      creationDate = String(row.value);
    }
    if (row.id === 'detailLastAnalysis' && row.value) {
      lastAnalysis = String(row.value);
    }
  }
  let freshnessLine = '';
  const analysisFreshness = resolveVtUiField<{ days?: number | null }>(res, 'analysisFreshness');
  if (analysisFreshness?.days != null) {
    freshnessLine =
      analysisFreshness.days === 0
        ? ct('analysisFreshnessToday')
        : ct('analysisFreshnessDays', { n: analysisFreshness.days });
  }
  const reputation = resolveVtUiField(res, 'reputation');
  const repRaw =
    reputation !== undefined && reputation !== null && reputation !== ''
      ? String(reputation)
      : '';
  const rep = repRaw && repRaw !== '0' && repRaw !== '—' ? repRaw : '';

  const facts = el('div', 'vt-panel-facts');
  appendFact(facts, ct('panelMetaCreated'), formatPanelDateShort(creationDate));
  appendFact(facts, ct('panelMetaLast'), formatPanelDateShort(lastAnalysis));
  appendFact(facts, ct('panelMetaFresh'), freshnessLine);
  appendFact(facts, ct('domainBadgeReputation'), rep);
  if (facts.childElementCount > 0) {
    panel.appendChild(facts);
  }

  if (iocKind === 'ip') {
    appendAbuseSection(panel, res);
  }
  if (iocKind === 'ip' || iocKind === 'domain' || iocKind === 'url') {
    appendUsomSection(panel, res);
  }
  appendAdditionalPeerSections(panel, res);

  const foot = el('div', 'vt-domain-panel-foot');
  const actions = el('div', 'vt-domain-panel-actions');
  const copyBtn = el('button', 'vt-domain-panel-copy', ct('copySummary'));
  copyBtn.type = 'button';
  copyBtn.setAttribute('data-vt-copy-summary', '1');
  actions.appendChild(copyBtn);

  const openUiBtn = el(
    'button',
    'vt-domain-panel-copy vt-domain-panel-open-ui',
    ct('panelOpenInSkuldSight'),
  );
  openUiBtn.type = 'button';
  openUiBtn.setAttribute('data-vt-open-ui', '1');
  actions.appendChild(openUiBtn);
  foot.appendChild(actions);

  const links = el('div', 'vt-domain-panel-links');
  if (iocKind === 'ip') {
    const abuse = resolveAbuseDetail(res) as { ok?: boolean; abuseLink?: string } | undefined;
    if (abuse && abuse.ok === true && abuse.abuseLink) {
      const href = sanitizeAbuseReportUrl(abuse.abuseLink);
      if (href) {
        appendExternalLink(
          links,
          'vt-domain-panel-link vt-panel-abuse-link',
          href,
          ct('panelAbuseOpenShort'),
        );
      }
    }
  }

  if (permalink) {
    const vtLinkLabel = iocKind === 'ip' ? ct('openReportShort') : ct('domainBadgeOpenVtReport');
    appendExternalLink(links, 'vt-domain-panel-link', permalink, vtLinkLabel);
  }
  if (links.childElementCount > 0) {
    foot.appendChild(links);
  }
  panel.appendChild(foot);
}

/** Kullanıcı ayarlarına göre VT tarama sonucundan panoya kopyalanacak özet satırını üretir. */
export function buildPanelSummaryLine(
  res: ContentScanResult | null,
  domain: string,
): string {
  const payload: ContentScanResult = {
    ...(res ?? {}),
    ioc: (res && res.ioc) || domain || '',
    iocKind: (res && res.iocKind) || 'domain',
  };
  return renderCopySummary(payload, {
    translate: ct,
    config: cs.contentCopySummaryConfig || undefined,
  });
}
