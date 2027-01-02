// Sayfa içi IoC detay paneli — DOM API render (XSS-safe textContent / güvenli linkler).

import { lang, pluralKey, resolveErrorMessage } from '@/i18n';

import { createSvgIcon } from '@/shared/ui-icons';
import { renderCopySummary } from '@/shared/summary';
import { localizedIocKind } from '@/shared/summary/fields';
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
import { catalogEntriesForResultCards, type IntegrationCatalogEntry } from '@/shared/integrations/catalog';
import { usomThreatFromLookup } from '@/shared/feeds/usom-address';
import { isKeylessSourceId, keylessHeadline, layer3Tone } from '@/shared/integrations/keyless';
import { hasOtxContext, otxPulseCountText } from '@/shared/integrations/otx';
import {
  genericPeerSummaryI18nKey,
  resolvePeerSummaryKindForPeer,
} from '@/shared/scan/peer-summary';
import { coverageGaps, hasFailedPeer, isIncompleteVerdict } from '@/shared/scan/coverage';
import { hasAnyPendingPeer, peerSlotStatus } from '@/shared/scan/peer-status';
import { abuseThreatFromScore } from '@/shared/threat-level';
import { ct } from '@/content/page-ioc';
import { cs, type ContentIocKind, type ContentScanResult } from '@/content/state';

type PeerTone = '' | 'is-mal' | 'is-susp' | 'is-clean' | 'is-context' | 'is-error' | 'is-pending' | 'is-note';

const RISK_TONES: Partial<Record<string, PeerTone>> = {
  malicious: 'is-mal',
  suspicious: 'is-susp',
  clean: 'is-clean',
};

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

/** Parts that outlive a redraw: the resize handle and the screen-reader line. */
const KEPT_PARTS = '[data-vt-panel-resize="1"], [data-vt-panel-live="1"]';

export function clearPanel(panel: HTMLElement): void {
  for (const child of Array.from(panel.childNodes)) {
    if (child instanceof Element && child.matches(KEPT_PARTS)) {
      continue;
    }
    child.remove();
  }
}

/** Names the panel and says its state aloud. The line stays in place, so each change is announced. */
export function announcePanel(panel: HTMLElement, text: string): void {
  let live = panel.querySelector<HTMLElement>('[data-vt-panel-live="1"]');
  if (!live) {
    live = el('div', 'vt-panel-live');
    live.setAttribute('data-vt-panel-live', '1');
    live.setAttribute('role', 'status');
    panel.prepend(live);
  }
  if (live.textContent !== text) {
    live.textContent = text;
  }
}

function openPanelFrame(panel: HTMLElement, label: string, state: string): void {
  clearPanel(panel);
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', `SkuldSight: ${label}`);
  announcePanel(panel, `${label}: ${state}`);
}

/** Shortens with an ellipsis; the full text stays in the tooltip. */
function clippedEl(tag: 'span' | 'div', className: string, text: string, max: number): HTMLElement {
  const node = el(tag, className, text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
  if (text.length > max) {
    node.title = text;
  }
  return node;
}

function createCloseButton(): HTMLButtonElement {
  const closeBtn = el('button', 'vt-domain-panel-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('data-vt-close', '1');
  closeBtn.setAttribute('aria-label', ct('panelClose'));
  closeBtn.title = ct('panelClose');
  return closeBtn;
}

function createCopyIocButton(form: 'raw' | 'safe'): HTMLButtonElement {
  const btn = el('button', 'vt-panel-ioc-copy');
  btn.type = 'button';
  btn.setAttribute('data-vt-copy-ioc', form);
  const title = ct(form === 'raw' ? 'copyIocTitle' : 'copyIocSafeTitle');
  btn.title = title;
  btn.setAttribute('aria-label', title);
  if (form === 'raw') {
    btn.appendChild(createSvgIcon(['M9 9h10v10H9z', 'M5 15V5h10'], undefined, 14));
  } else {
    btn.textContent = '[.]';
  }
  return btn;
}

/** The indicator with its two copy buttons, on its own line under the verdict. */
function appendIocRow(panel: HTMLElement, label: string): void {
  const row = el('div', 'vt-panel-ioc-row');
  row.appendChild(el('strong', 'vt-domain-panel-domain', label));
  row.appendChild(createCopyIocButton('raw'));
  row.appendChild(createCopyIocButton('safe'));
  panel.appendChild(row);
}

/** Loading / error: the same frame, with the state in place of a verdict. */
function appendPanelHead(panel: HTMLElement, label: string, state: string): void {
  const hero = el('div', 'vt-panel-hero is-neutral');
  const main = el('div', 'vt-panel-hero-main');
  main.appendChild(el('span', 'vt-panel-verdict-label', state));
  hero.appendChild(main);
  hero.appendChild(createCloseButton());
  panel.appendChild(hero);
  appendIocRow(panel, label);
}

function verdictLabel(res: ContentScanResult): string {
  const risk: BadgeRisk = payloadToBadgeRisk(res);
  if (risk === 'malicious') {
    return ct('panelVerdictMalicious');
  }
  if (risk === 'suspicious') {
    return ct('panelVerdictSuspicious');
  }
  if (risk === 'clean') {
    return ct('panelVerdictClean');
  }
  return ct(isIncompleteVerdict(res) ? 'panelVerdictIncomplete' : 'panelVerdictUnknown');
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

const PANEL_THREAT_LABEL_MAX = 40;
const PANEL_ERROR_MAX = 180;

/** Verdict first, then what qualifies it; the ratio and the close button sit on the right. */
function appendResultHero(
  panel: HTMLElement,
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
  main.appendChild(el('span', 'vt-panel-verdict-label', verdictLabel(res)));
  const severityChip = resolveSeverityChip(res);
  if (severityChip) {
    main.appendChild(el('span', 'vt-panel-verdict-sev', severityChip));
  }
  if (isPartial) {
    main.appendChild(el('span', 'vt-panel-verdict-updating', ct('panelVerdictUpdating')));
  }
  hero.appendChild(main);

  if (detectionRatio !== '—') {
    const ratio = el('span', 'vt-panel-verdict-ratio', detectionRatio);
    ratio.title = ct('domainBadgeDetectionRatio');
    hero.appendChild(ratio);
  }
  hero.appendChild(createCloseButton());
  panel.appendChild(hero);
}

/** Tarama devam ederken panelde yükleme durumu gösterir. */
export function renderPanelLoading(panel: HTMLElement, domain: string): void {
  panel.removeAttribute(PANEL_RESULT_SIG_ATTR);
  openPanelFrame(panel, domain, ct('domainBadgeScanning'));
  appendPanelHead(panel, domain, ct('domainBadgeScanning'));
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

function createRetryButton(): HTMLButtonElement {
  const btn = el('button', 'vt-domain-panel-copy', ct('panelRetry'));
  btn.type = 'button';
  btn.setAttribute('data-vt-retry', '1');
  return btn;
}

/** Tarama başarısız olduğunda panelde hata mesajı gösterir. */
export function renderPanelError(panel: HTMLElement, domain: string, error: unknown): void {
  const msg = resolveErrorMessage(
    typeof error === 'object' && error !== null
      ? (error as { errorKey?: string; errorVars?: Record<string, string | number>; error?: string })
      : { error: String(error || ct('domainBadgeScanFailed')) },
  );
  panel.removeAttribute(PANEL_RESULT_SIG_ATTR);
  openPanelFrame(panel, domain, String(msg));
  appendPanelHead(panel, domain, ct('domainBadgeScanFailed'));
  panel.appendChild(clippedEl('div', 'vt-domain-panel-status is-error', String(msg), PANEL_ERROR_MAX));
  const actions = el('div', 'vt-domain-panel-actions');
  actions.appendChild(createRetryButton());
  panel.appendChild(actions);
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
  const fact = el('span', 'vt-panel-fact');
  fact.appendChild(el('span', 'vt-panel-fact-k', key));
  fact.appendChild(el('span', 'vt-panel-fact-v', String(value)));
  host.appendChild(fact);
}

interface PeerRow {
  text: string;
  tone: PeerTone;
  /** A second, quieter line. */
  sub?: string;
  /** Report page of the source. */
  href?: string;
}

/** One source: its name, what it found, and a link to its report. */
function appendPeerRow(host: HTMLElement, name: string, row: PeerRow): void {
  const block = el('div', `vt-panel-peer${row.tone ? ` ${row.tone}` : ''}`);
  block.appendChild(el('span', 'vt-panel-peer-tag', name));
  block.appendChild(clippedEl('span', 'vt-panel-peer-sum', row.text, PANEL_ERROR_MAX));
  if (row.href) {
    const link = el('a', 'vt-panel-peer-link', '↗');
    link.href = row.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const title = `${name}: ${ct('panelOpenReport')}`;
    link.title = title;
    link.setAttribute('aria-label', title);
    block.appendChild(link);
  }
  if (row.sub) {
    const sub = el('span', 'vt-panel-peer-sub', row.sub);
    sub.title = row.sub;
    block.appendChild(sub);
  }
  host.appendChild(block);
}

function vtRow(res: ContentScanResult): PeerRow | null {
  const href = sanitizePermalink(resolveVtUiField<string>(res, 'permalink') ?? res.permalink ?? '');
  if (resolveVtUiField(res, 'vtNotFound') === true) {
    return { text: ct('resultVtNotFoundShort'), tone: '', href };
  }
  const stats = resolveVtStats(res) ?? {};
  const { sum, detected } = engineTotals(stats);
  if (sum > 0) {
    const malicious = Number(stats.malicious) || 0;
    const suspicious = Number(stats.suspicious) || 0;
    return {
      text:
        [
          malicious ? ct('batchCountMalicious', { n: malicious }) : '',
          suspicious ? ct('batchCountSuspicious', { n: suspicious }) : '',
        ].filter(Boolean).join(' · ') || `${detected} / ${sum}`,
      tone: malicious ? 'is-mal' : suspicious ? 'is-susp' : '',
      href,
    };
  }
  const status = peerSlotStatus(res, 'vt');
  if (status === 'pending') {
    return { text: ct('resultProvStatusPending'), tone: 'is-pending' };
  }
  if (status === 'error') {
    return { text: resolveErrorMessage(getPeerSlot(res, 'vt') || {}), tone: 'is-error' };
  }
  return status === 'ok' ? { text: ct('resultVtNoStats'), tone: 'is-note', href } : null;
}

interface AbusePanelDetail {
  ok?: boolean;
  score?: number;
  totalReports?: number;
  categoryBreakdown?: Array<{ categoryId?: unknown; categoryName?: string; count?: number }>;
  error?: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
  abuseLink?: string;
}

function abuseRow(res: ContentScanResult): PeerRow | null {
  const kind = resolvePeerSummaryKindForPeer(res, 'abuse');
  if (kind === 'pending') {
    return { text: ct('resultProvStatusPending'), tone: 'is-pending' };
  }
  const abuse = resolveAbuseDetail(res) as AbusePanelDetail | undefined;
  if (abuse?.ok !== true) {
    if (abuse?.error === 'not_configured') {
      return { text: ct('abuseNotConfiguredShort'), tone: 'is-note' };
    }
    const slot = res.peerSlots?.abuse;
    if (kind !== 'error' && peerSlotStatus(res, 'abuse') !== 'error' && abuse?.ok !== false) {
      return null;
    }
    return {
      text: resolveErrorMessage({
        errorKey: abuse?.errorKey || slot?.errorKey,
        error: abuse?.error || slot?.error,
        errorVars: abuse?.errorVars || slot?.errorVars,
      }),
      tone: 'is-error',
    };
  }
  const score = abuse.score != null && Number.isFinite(abuse.score) ? abuse.score : null;
  const reports = abuse.totalReports;
  const text =
    score !== null && reports != null
      ? ct('panelAbuseCompact', { score, reports })
      : score !== null
        ? `${score}/100`
        : reports != null
          ? `${ct('panelAbuseReports')}: ${reports}`
          : '—';
  return {
    text,
    tone: RISK_TONES[abuseThreatFromScore(abuse.score)] ?? '',
    sub: (Array.isArray(abuse.categoryBreakdown) ? abuse.categoryBreakdown.slice(0, 2) : [])
      .map((c) => `${String(c.categoryName || `#${String(c.categoryId)}`)} (${String(c.count)})`)
      .join(' · '),
    href: sanitizeAbuseReportUrl(abuse.abuseLink),
  };
}

function usomRow(res: ContentScanResult): PeerRow | null {
  // Pending wins over any stale flat/error detail so timeout text cannot flash mid-stream.
  if (resolvePeerSummaryKindForPeer(res, 'usom') === 'pending') {
    return { text: ct('resultProvStatusPending'), tone: 'is-pending' };
  }
  const usom = resolveUsomDetail(res) as
    | { ok?: boolean; listed?: boolean; error?: string; errorKey?: string }
    | undefined;
  const slot = res.peerSlots?.usom;
  if (usom ? usom.ok === false : peerSlotStatus(res, 'usom') === 'error') {
    return {
      text: resolveErrorMessage({
        errorKey: usom?.errorKey || slot?.errorKey,
        error: usom?.error || slot?.error,
        errorVars: slot?.errorVars,
      }),
      tone: 'is-error',
    };
  }
  if (!usom) {
    return null;
  }
  return {
    text: ct(
      usom.listed === true ? 'usomListedShort' : usom.listed === false ? 'usomNotListedShort' : 'usomLookupPending',
    ),
    tone: usomThreatFromLookup(usom) === 'malicious' ? 'is-mal' : '',
  };
}

function otherPeerRow(res: ContentScanResult, id: IntegrationCatalogEntry['id']): PeerRow {
  const kind = resolvePeerSummaryKindForPeer(res, id);
  const genericKey = genericPeerSummaryI18nKey(kind);
  if (genericKey === 'resultProvStatusPending') {
    return { text: ct('resultProvStatusPending'), tone: 'is-pending' };
  }
  if (kind === 'error' || genericKey === 'resultProvStatusError') {
    return {
      text: resolveErrorMessage(getPeerSlot(res, id) || {}) || ct('resultProvStatusError'),
      tone: 'is-error',
    };
  }
  const detail = resolvePeerDetail(res, id);
  if (id === 'otx') {
    return {
      text: detail?.found === true ? ct('otxPulseCount', { count: otxPulseCountText(detail) }) : ct('otxNoDataShort'),
      tone: hasOtxContext(detail) ? 'is-context' : '',
    };
  }
  const risk = payloadToBadgeRisk({ ok: true, threatLevel: peerSignals(res, id)?.threatLevel });
  const tone = RISK_TONES[risk] ?? '';
  if (isKeylessSourceId(id)) {
    if (id === 'layer3intel') {
      const scoreTone = layer3Tone(detail);
      const colors = { low: 'is-clean', medium: 'is-susp', high: 'is-mal', '': 'is-context' } as const;
      return { text: keylessHeadline(id, detail, ct), tone: colors[scoreTone] };
    }
    return { text: keylessHeadline(id, detail, ct), tone: detail?.found === true && !tone ? 'is-context' : tone };
  }
  if (id === 'urlscan') {
    const key =
      detail?.found !== true
        ? 'urlscanNoDataShort'
        : detail.classification === 'malicious'
          ? 'urlscanClassificationMalicious'
          : detail.classification === 'legitimate'
            ? 'urlscanClassificationLegitimate'
            : 'urlscanClassificationUnknown';
    return { text: ct(key), tone };
  }
  return { text: ct(detail?.found === true ? 'abusechMatchShort' : 'abusechNoDataShort'), tone };
}

/** The independent sources behind the aggregate verdict, in catalog order. */
function appendSources(panel: HTMLElement, res: ContentScanResult, iocKind: ContentIocKind): void {
  const host = el('div', 'vt-panel-sources');
  const { expired, stopped, vtNotAsked } = coverageGaps(res);
  for (const entry of catalogEntriesForResultCards()) {
    const status = peerSlotStatus(res, entry.id);
    const gapKey = expired.includes(entry.id)
      ? 'coverageRowExpired'
      : stopped.includes(entry.id)
        ? 'coverageRowStopped'
        : entry.id === 'vt' && vtNotAsked
          ? 'coverageRowNotAsked'
          : '';
    if (gapKey) {
      appendPeerRow(host, ct(entry.displayNameKey), { text: ct(gapKey), tone: 'is-note' });
      continue;
    }
    if (status === 'disabled' || status === 'skipped') continue;
    let row: PeerRow | null;
    if (entry.id === 'vt') row = vtRow(res);
    else if (entry.id === 'abuse') row = iocKind === 'ip' ? abuseRow(res) : null;
    else if (entry.id === 'usom') row = iocKind === 'file' ? null : usomRow(res);
    else row = status ? otherPeerRow(res, entry.id) : null;
    if (row) appendPeerRow(host, ct(entry.displayNameKey), row);
  }
  if (host.childElementCount > 0) {
    panel.appendChild(host);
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
    lang(),
    label,
    res.persistError ? 'p' : '',
    res.asyncPeersFailed ? 'a' : '',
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
      String(detail?.totalReports ?? ''),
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
  const vtNotFound = resolveVtUiField(res, 'vtNotFound') === true;
  const { sum: totalEngines, detected } = engineTotals(resolveVtStats(res) ?? {});
  const detectionRatio = !vtNotFound && totalEngines > 0 ? `${detected} / ${totalEngines}` : '—';
  const isPartial = hasAnyPendingPeer(res);
  const verdict = verdictLabel(res);
  openPanelFrame(
    panel,
    label,
    [verdict, detectionRatio !== '—' ? detectionRatio : '', isPartial ? ct('panelVerdictUpdating') : '']
      .filter(Boolean)
      .join(', '),
  );

  appendResultHero(panel, res, detectionRatio, isPartial);
  appendIocRow(panel, label);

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
        : ct(pluralKey('analysisFreshnessDays', analysisFreshness.days), { n: analysisFreshness.days });
  }
  const reputation = resolveVtUiField(res, 'reputation');
  const repRaw =
    reputation !== undefined && reputation !== null && reputation !== ''
      ? String(reputation)
      : '';
  const rep = repRaw && repRaw !== '0' && repRaw !== '—' ? repRaw : '';

  const facts = el('div', 'vt-panel-facts');
  facts.appendChild(el('span', 'vt-panel-fact', localizedIocKind(iocKind, ct)));
  const threatLabel = resolveVtUiField<{ suggestedLabel?: string }>(res, 'threatContext')?.suggestedLabel;
  if (threatLabel) {
    facts.appendChild(clippedEl('span', 'vt-panel-fact vt-panel-verdict-tag', String(threatLabel), PANEL_THREAT_LABEL_MAX));
  }
  if (freshnessLine) {
    const fresh = el('span', 'vt-panel-fact', freshnessLine);
    fresh.title = formatPanelDateShort(lastAnalysis);
    facts.appendChild(fresh);
  } else {
    appendFact(facts, ct('panelMetaLast'), formatPanelDateShort(lastAnalysis));
  }
  appendFact(facts, ct('panelMetaCreated'), formatPanelDateShort(creationDate));
  appendFact(facts, ct('domainBadgeReputation'), rep);
  panel.appendChild(facts);

  appendSources(panel, res, iocKind);

  if (res.persistError || res.asyncPeersFailed) {
    panel.appendChild(
      el(
        'div',
        'vt-domain-panel-status is-note',
        ct(res.persistError ? 'toastScanPersistFailed' : 'toastAsyncPeersIncomplete'),
      ),
    );
  }

  const actions = el('div', 'vt-domain-panel-actions');
  const copyBtn = el('button', 'vt-domain-panel-copy', ct('copySummary'));
  copyBtn.type = 'button';
  copyBtn.setAttribute('data-vt-copy-summary', '1');
  const openUiBtn = el('button', 'vt-domain-panel-copy', ct('panelOpenInSkuldSight'));
  openUiBtn.type = 'button';
  openUiBtn.setAttribute('data-vt-open-ui', '1');
  actions.append(copyBtn, openUiBtn);
  if (!isPartial && hasFailedPeer(res)) {
    actions.prepend(createRetryButton());
  }
  if (cs.contentIocListMode === 'blacklist') {
    const exclude = el('button', 'vt-domain-panel-copy is-quiet', ct('panelExcludeSite'));
    exclude.type = 'button';
    exclude.setAttribute('data-vt-exclude-site', '1');
    actions.append(exclude);
  }
  panel.appendChild(actions);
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
