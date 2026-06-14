// Sayfa içi IoC detay paneli — HTML üretimi ve özet satırı.

import { resolveErrorMessage } from '@/i18n';
import type { CopySummaryKind } from '@/shared/ioc';

import { buildSummaryLine } from '@/content/content-utils';
import { ct } from '@/content/page-ioc';
import { cs, type ContentIocKind, type ContentScanResult } from '@/content/state';

/** Panel HTML'inde XSS'i önlemek için metin değerlerini kaçışlar. */
function escapePanelHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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
    return '#';
  }
  try {
    const parsed = new URL(href);
    if (parsed.protocol !== 'https:') {
      return '#';
    }
    if (parsed.hostname !== 'www.virustotal.com') {
      return '#';
    }
    return parsed.href;
  } catch {
    return '#';
  }
}

/** Panel üst bölümü — IoC etiketi ve kapat düğmesi HTML'i. */
function panelHtmlHead(domain: string): string {
  return (
    '<div class="vt-domain-panel-head">' +
    '<strong class="vt-domain-panel-domain">' +
    escapePanelHtml(domain) +
    '</strong>' +
    '<button type="button" class="vt-domain-panel-close" data-vt-close="1" aria-label="' +
    escapePanelHtml(ct('panelClose')) +
    '">✕</button>' +
    '</div>'
  );
}

/** Tarama devam ederken panelde gösterilecek yükleme durumu HTML'i. */
export function panelHtmlLoading(domain: string): string {
  return (
    panelHtmlHead(domain) +
    '<div class="vt-domain-panel-status">' +
    ct('domainBadgeScanning') +
    '</div>'
  );
}

/** Tarama başarısız olduğunda panelde gösterilecek hata mesajı HTML'i. */
export function panelHtmlError(domain: string, error: unknown): string {
  const msg = resolveErrorMessage(
    typeof error === 'object' && error !== null
      ? (error as { errorKey?: string; errorVars?: Record<string, string | number>; error?: string })
      : { error: String(error || ct('domainBadgeScanFailed')) },
  );
  return (
    panelHtmlHead(domain) +
    '<div class="vt-domain-panel-status is-error">' +
    escapePanelHtml(String(msg).slice(0, 180)) +
    '</div>'
  );
}

/** IP taramalarında AbuseIPDB skor, rapor sayısı ve kategori özetini kompakt blok olarak üretir. */
function panelAbuseSectionHtml(res: ContentScanResult): string {
  const abuse = res.abuseipdb;
  if (!abuse || abuse.ok !== true) {
    if (abuse && abuse.error === 'not_configured') {
      return (
        '<div class="vt-panel-abuse-compact is-note">' +
        escapePanelHtml(ct('abuseNotConfigured')) +
        '</div>'
      );
    }
    return '';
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
  return (
    '<div class="vt-panel-abuse-compact">' +
    '<span class="vt-panel-abuse-tag">ABU</span>' +
    (summary
      ? '<span class="vt-panel-abuse-sum">' + escapePanelHtml(summary) + '</span>'
      : '') +
    (catLine ? '<span class="vt-panel-abuse-cats">' + escapePanelHtml(catLine) + '</span>' : '') +
    '</div>'
  );
}

/** Panel alt bölümünde AbuseIPDB detay sayfasına giden güvenli harici link HTML'i. */
function panelAbuseFootLink(res: ContentScanResult): string {
  const abuse = res.abuseipdb;
  if (!abuse || abuse.ok !== true || !abuse.abuseLink) {
    return '';
  }
  const href = sanitizeAbuseReportUrl(abuse.abuseLink);
  if (!href) {
    return '';
  }
  return (
    '<a class="vt-domain-panel-link vt-panel-abuse-link" href="' +
    escapePanelHtml(href) +
    '" target="_blank" rel="noopener noreferrer">' +
    escapePanelHtml(ct('panelAbuseOpenShort')) +
    '</a>'
  );
}

/** Meta alan değerinin panelde gösterilmeye değer olup olmadığını kontrol eder. */
function panelMetaValueEmpty(value: unknown): boolean {
  const v = String(value ?? '').trim();
  return !v || v === '—' || v === '-';
}

/** ISO tarih veya uzun metni panel meta satırında kısa formata indirir. */
function formatPanelDateShort(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw || raw === '—') {
    return '';
  }
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1]! : raw.length > 16 ? raw.slice(0, 16) + '…' : raw;
}

/** Tek bir etiket-değer çiftini panel fact satırı HTML'i olarak üretir. */
function panelFactHtml(label: string, value: unknown): string {
  if (panelMetaValueEmpty(value)) {
    return '';
  }
  return (
    '<div class="vt-panel-fact">' +
    '<span class="vt-panel-fact-k">' +
    escapePanelHtml(label) +
    '</span>' +
    '<span class="vt-panel-fact-v">' +
    escapePanelHtml(String(value)) +
    '</span></div>'
  );
}

/** Başarılı VT tarama sonucunu motor istatistikleri, meta bilgiler ve eylem düğmeleriyle panel HTML'ine dönüştürür. */
export function panelHtmlResult(
  label: string,
  res: ContentScanResult,
  iocKind: ContentIocKind,
): string {
  const s = res.stats ?? {};
  const permalink = sanitizePermalink(res.permalink ?? '#');
  const totalEngines =
    (Number(s.malicious) || 0) +
    (Number(s.suspicious) || 0) +
    (Number(s.undetected) || 0) +
    (Number(s.harmless) || 0) +
    (Number(s.timeout) || 0) +
    (Number(s.failure) || 0);
  const detected = (Number(s.malicious) || 0) + (Number(s.suspicious) || 0);
  const detectionRatio = totalEngines > 0 ? detected + ' / ' + totalEngines : '—';
  const details = Array.isArray(res.details) ? res.details : [];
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
  const threatLabel =
    res.threatContext?.suggestedLabel
      ? String(res.threatContext.suggestedLabel).slice(0, 48)
      : '';
  let severityLine = '';
  if (res.threatSeverity?.level) {
    const short = String(res.threatSeverity.level).replace(/^SEVERITY_/, '');
    const skey = 'vtSeverity_' + short;
    const sl = ct(skey);
    severityLine = sl !== skey ? sl : short;
  }
  let freshnessLine = '';
  if (res.analysisFreshness?.days != null) {
    freshnessLine =
      res.analysisFreshness.days === 0
        ? ct('analysisFreshnessToday')
        : ct('analysisFreshnessDays', { n: res.analysisFreshness.days });
  }
  const repRaw =
    res.reputation !== undefined && res.reputation !== null && res.reputation !== ''
      ? String(res.reputation)
      : '';
  const rep = repRaw && repRaw !== '0' && repRaw !== '—' ? repRaw : '';
  const abuseHtml = iocKind === 'ip' ? panelAbuseSectionHtml(res) : '';
  const abuseFootLink = iocKind === 'ip' ? panelAbuseFootLink(res) : '';
  const vtLinkLabel = iocKind === 'ip' ? ct('openReportShort') : ct('domainBadgeOpenVtReport');
  const lastShort = formatPanelDateShort(lastAnalysis);
  const facts =
    panelFactHtml(ct('domainBadgeThreatLabel'), threatLabel) +
    panelFactHtml(ct('domainBadgeCreationDate'), creationDate) +
    panelFactHtml(ct('domainBadgeReputation'), rep) +
    panelFactHtml('', severityLine) +
    panelFactHtml('', freshnessLine) +
    panelFactHtml(ct('panelMetaLast'), lastShort);
  const factsBlock = facts ? '<div class="vt-panel-facts">' + facts + '</div>' : '';
  return (
    panelHtmlHead(label) +
    '<div class="vt-domain-panel-metrics">' +
    '<span class="vt-domain-panel-chip is-mal">' +
    ct('domainBadgeMalShort') +
    ' <strong>' +
    String(s.malicious || 0) +
    '</strong></span>' +
    '<span class="vt-domain-panel-chip is-susp">' +
    ct('domainBadgeSuspShort') +
    ' <strong>' +
    String(s.suspicious || 0) +
    '</strong></span>' +
    '<span class="vt-domain-panel-chip is-und">' +
    ct('domainBadgeUndShort') +
    ' <strong>' +
    String(s.undetected || 0) +
    '</strong></span>' +
    (detectionRatio !== '—'
      ? '<span class="vt-domain-panel-chip is-ratio" title="' +
        escapePanelHtml(ct('domainBadgeDetectionRatio')) +
        '"><strong>' +
        escapePanelHtml(detectionRatio) +
        '</strong></span>'
      : '') +
    '</div>' +
    factsBlock +
    abuseHtml +
    '<div class="vt-domain-panel-foot">' +
    '<button type="button" class="vt-domain-panel-copy" data-vt-copy-summary="1">' +
    ct('copySummary') +
    '</button>' +
    abuseFootLink +
    '<a class="vt-domain-panel-link" href="' +
    escapePanelHtml(permalink) +
    '" target="_blank" rel="noopener noreferrer">' +
    vtLinkLabel +
    '</a>' +
    '</div>'
  );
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
  const cfg = cs.contentCopySummaryFields;
  const kind = (payload.iocKind || 'domain') as CopySummaryKind;
  const enabledFields =
    cfg && typeof cfg === 'object' && cfg[kind] ? cfg[kind] : undefined;
  return buildSummaryLine(payload, ct, enabledFields);
}
