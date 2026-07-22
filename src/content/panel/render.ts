// Sayfa içi IoC detay paneli — DOM API render (XSS-safe textContent / güvenli linkler).

import { resolveErrorMessage } from '@/i18n';

import { renderCopySummary } from '@/shared/summary';
import {
  resolveAbuseDetail,
  resolveUsomDetail,
  resolveVtDetails,
  resolveVtStats,
  resolveVtUiField,
} from '@/shared/scan/peer-slot-read';
import { peerSlotStatus } from '@/shared/scan/peer-status';
import { ct } from '@/content/page-ioc';
import { cs, type ContentIocKind, type ContentScanResult } from '@/content/state';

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
  panel.replaceChildren();
}

function appendPanelHead(panel: HTMLElement, domain: string): void {
  const head = el('div', 'vt-domain-panel-head');
  head.appendChild(el('strong', 'vt-domain-panel-domain', domain));
  const closeBtn = el('button', 'vt-domain-panel-close', '✕');
  closeBtn.type = 'button';
  closeBtn.setAttribute('data-vt-close', '1');
  closeBtn.setAttribute('aria-label', ct('panelClose'));
  head.appendChild(closeBtn);
  panel.appendChild(head);
}

/** Tarama devam ederken panelde yükleme durumu gösterir. */
export function renderPanelLoading(panel: HTMLElement, domain: string): void {
  clearPanel(panel);
  appendPanelHead(panel, domain);
  panel.appendChild(el('div', 'vt-domain-panel-status', ct('domainBadgeScanning')));
}

/** Tarama başarısız olduğunda panelde hata mesajı gösterir. */
export function renderPanelError(panel: HTMLElement, domain: string, error: unknown): void {
  const msg = resolveErrorMessage(
    typeof error === 'object' && error !== null
      ? (error as { errorKey?: string; errorVars?: Record<string, string | number>; error?: string })
      : { error: String(error || ct('domainBadgeScanFailed')) },
  );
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
  if (panelMetaValueEmpty(value)) {
    return;
  }
  const fact = el('div', 'vt-panel-fact');
  fact.appendChild(el('span', 'vt-panel-fact-k', label));
  fact.appendChild(el('span', 'vt-panel-fact-v', String(value)));
  host.appendChild(fact);
}

function appendAbuseSection(host: HTMLElement, res: ContentScanResult): void {
  const slotStatus = peerSlotStatus(res, 'abuse');
  if (slotStatus === 'disabled' || slotStatus === 'skipped') {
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
      host.appendChild(el('div', 'vt-panel-abuse-compact is-note', ct('abuseNotConfigured')));
      return;
    }
    if (res.asyncPeersPending === true || slotStatus === 'pending') {
      host.appendChild(el('div', 'vt-panel-abuse-compact is-note', ct('abuseChecking')));
      return;
    }
    if (slotStatus === 'error' || (abuse && abuse.ok === false)) {
      const abuseSlot = res.peerSlots?.abuse;
      const msg = resolveErrorMessage({
        errorKey: (abuse as { errorKey?: string } | undefined)?.errorKey || abuseSlot?.errorKey,
        error: abuse?.error || abuseSlot?.error,
      });
      host.appendChild(
        el('div', 'vt-panel-abuse-compact is-note', msg || ct('abuseLookupFailed')),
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
    summary = ct('panelAbuseCompact')
      .replace('{score}', parts[0]!)
      .replace('{reports}', parts[1]!);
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
  const block = el('div', 'vt-panel-abuse-compact');
  block.appendChild(el('span', 'vt-panel-abuse-tag', 'ABU'));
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
  const usom = resolveUsomDetail(res) as
    | { ok?: boolean; listed?: boolean; error?: string; errorKey?: string }
    | undefined;
  const usomSlot = res.peerSlots?.usom;
  if (!usom) {
    if (res.asyncPeersPending === true || slotStatus === 'pending') {
      host.appendChild(el('div', 'vt-panel-abuse-compact is-note', ct('usomChecking')));
      return;
    }
    if (slotStatus === 'error') {
      const msg = resolveErrorMessage({
        errorKey: usomSlot?.errorKey,
        error: usomSlot?.error,
      });
      host.appendChild(
        el('div', 'vt-panel-abuse-compact is-note', msg || ct('usomLookupFailed')),
      );
    }
    return;
  }
  if (usom.ok === false) {
    const msg = resolveErrorMessage({
      errorKey: usom.errorKey || usomSlot?.errorKey,
      error: usom.error,
    });
    host.appendChild(
      el('div', 'vt-panel-abuse-compact is-note', msg || ct('usomLookupFailed')),
    );
    return;
  }
  const line =
    usom.listed === true
      ? ct('usomListedShort')
      : usom.listed === false
        ? ct('usomNotListedShort')
        : ct('usomLookupPending');
  const block = el(
    'div',
    `vt-panel-abuse-compact${usom.listed === true ? ' is-mal' : usom.listed === false ? ' is-clean' : ''}`,
    `USOM · ${line}`,
  );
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

/** Başarılı VT tarama sonucunu panel DOM'una yazar. */
export function renderPanelResult(
  panel: HTMLElement,
  label: string,
  res: ContentScanResult,
  iocKind: ContentIocKind,
): void {
  clearPanel(panel);
  appendPanelHead(panel, label);

  const s = resolveVtStats(res) ?? {};
  const permalink = sanitizePermalink(
    resolveVtUiField<string>(res, 'permalink') ?? res.permalink ?? '',
  );
  const totalEngines =
    (Number(s.malicious) || 0) +
    (Number(s.suspicious) || 0) +
    (Number(s.undetected) || 0) +
    (Number(s.harmless) || 0) +
    (Number(s.timeout) || 0) +
    (Number(s.failure) || 0);
  const detected = (Number(s.malicious) || 0) + (Number(s.suspicious) || 0);
  const detectionRatio = totalEngines > 0 ? detected + ' / ' + totalEngines : '—';

  const metrics = el('div', 'vt-domain-panel-metrics');
  const mal = el('span', 'vt-domain-panel-chip is-mal', ct('domainBadgeMalShort') + ' ');
  mal.appendChild(el('strong', undefined, String(s.malicious || 0)));
  const susp = el('span', 'vt-domain-panel-chip is-susp', ct('domainBadgeSuspShort') + ' ');
  susp.appendChild(el('strong', undefined, String(s.suspicious || 0)));
  const und = el('span', 'vt-domain-panel-chip is-und', ct('domainBadgeUndShort') + ' ');
  und.appendChild(el('strong', undefined, String(s.undetected || 0)));
  metrics.appendChild(mal);
  metrics.appendChild(susp);
  metrics.appendChild(und);
  if (detectionRatio !== '—') {
    const ratio = el('span', 'vt-domain-panel-chip is-ratio');
    ratio.title = ct('domainBadgeDetectionRatio');
    ratio.appendChild(el('strong', undefined, detectionRatio));
    metrics.appendChild(ratio);
  }
  panel.appendChild(metrics);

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
  const threatContext = resolveVtUiField<{ suggestedLabel?: string }>(res, 'threatContext');
  const threatLabel = threatContext?.suggestedLabel
    ? String(threatContext.suggestedLabel).slice(0, 48)
    : '';
  let severityLine = '';
  const threatSeverity = resolveVtUiField<{ level?: string }>(res, 'threatSeverity');
  if (threatSeverity?.level) {
    const short = String(threatSeverity.level).replace(/^SEVERITY_/, '');
    const skey = 'vtSeverity_' + short;
    const sl = ct(skey);
    severityLine = sl !== skey ? sl : short;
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
  appendFact(facts, ct('domainBadgeThreatLabel'), threatLabel);
  appendFact(facts, ct('domainBadgeCreationDate'), creationDate);
  appendFact(facts, ct('domainBadgeReputation'), rep);
  appendFact(facts, '', severityLine);
  appendFact(facts, '', freshnessLine);
  appendFact(facts, ct('panelMetaLast'), formatPanelDateShort(lastAnalysis));
  if (facts.childElementCount > 0) {
    panel.appendChild(facts);
  }

  if (iocKind === 'ip') {
    appendAbuseSection(panel, res);
  }
  if (iocKind === 'ip' || iocKind === 'domain' || iocKind === 'url') {
    appendUsomSection(panel, res);
  }

  const foot = el('div', 'vt-domain-panel-foot');
  const copyBtn = el('button', 'vt-domain-panel-copy', ct('copySummary'));
  copyBtn.type = 'button';
  copyBtn.setAttribute('data-vt-copy-summary', '1');
  foot.appendChild(copyBtn);

  if (iocKind === 'ip') {
    const abuse = resolveAbuseDetail(res) as { ok?: boolean; abuseLink?: string } | undefined;
    if (abuse && abuse.ok === true && abuse.abuseLink) {
      const href = sanitizeAbuseReportUrl(abuse.abuseLink);
      if (href) {
        appendExternalLink(foot, 'vt-domain-panel-link vt-panel-abuse-link', href, ct('panelAbuseOpenShort'));
      }
    }
  }

  if (permalink) {
    const vtLinkLabel = iocKind === 'ip' ? ct('openReportShort') : ct('domainBadgeOpenVtReport');
    appendExternalLink(foot, 'vt-domain-panel-link', permalink, vtLinkLabel);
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
