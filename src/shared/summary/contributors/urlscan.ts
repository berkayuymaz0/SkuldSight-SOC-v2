// URLScan.io summary contributor — ip/domain/url.

import { pluralKey } from '@/i18n';
import { peerSignals, resolvePeerDetail } from '@/shared/scan/peer-slot-read';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';
import { sanitizeUrlscanResultUrl } from '@/shared/integrations/urlscan';
import type { TranslateFn } from '../fields';
import type { CopySummaryProfileId, PeerFactSlice, SummaryPayloadLike, SummarySectionDef } from '../types';
import type { SummaryContributor } from './registry';
import { localizedThreatLevel, peerDisplayName } from '../threat-labels';

const URLSCAN_KINDS = new Set(['ip', 'domain', 'url']);
const DEFAULT_SEARCH_WINDOW_DAYS = 365;

const SECTIONS: SummarySectionDef[] = [
  {
    id: 'urlscan.status',
    group: 'sources',
    labelKey: 'optCopySectionUrlscanStatus',
    appliesTo: ['ip', 'domain', 'url'],
    defaultOn: { triage: true, report: true },
  },
  {
    id: 'urlscan.latest',
    group: 'sources',
    labelKey: 'optCopySectionUrlscanLatest',
    appliesTo: ['ip', 'domain', 'url'],
    defaultOn: { triage: false, report: true },
  },
  {
    id: 'urlscan.hosting',
    group: 'sources',
    labelKey: 'optCopySectionUrlscanHosting',
    appliesTo: ['ip', 'domain', 'url'],
    defaultOn: { triage: false, report: true },
  },
  {
    id: 'urlscan.link',
    group: 'links',
    labelKey: 'optCopySectionUrlscanLink',
    appliesTo: ['ip', 'domain', 'url'],
    defaultOn: { triage: true, report: true },
  },
];

function stringList(value: unknown, max = 8): string {
  if (!Array.isArray(value)) return '';
  return value.map(String).map((item) => item.trim()).filter(Boolean).slice(0, max).join(', ');
}

function searchWindowDays(detail: Record<string, unknown>): number {
  const raw = Number(detail.searchDateLimitDays);
  if (Number.isFinite(raw) && raw > 0) return Math.floor(raw);
  return DEFAULT_SEARCH_WINDOW_DAYS;
}

function classificationLabel(classification: string, t: TranslateFn): string {
  if (classification === 'malicious') return t('urlscanClassificationMalicious');
  if (classification === 'legitimate') return t('urlscanClassificationLegitimate');
  return t('urlscanClassificationUnknown');
}

function fieldLine(
  t: TranslateFn,
  fieldKey: string,
  value: string | number | null | undefined,
): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;
  return t('summaryUrlscanField', { field: t(fieldKey), value: text });
}

function contribute(payload: SummaryPayloadLike): PeerFactSlice {
  const status = peerSlotStatus(payload, 'urlscan');
  if (status === 'disabled' || status === 'skipped') return { status };
  if (status === 'pending' || isPeerPending(payload, 'urlscan')) return { status: 'pending' };
  const detail = resolvePeerDetail(payload, 'urlscan');
  if (status === 'error' || detail?.ok === false) {
    return { status: 'error', error: String(detail?.error || 'urlscan_error') };
  }
  if (!detail) return { status: status || 'pending' };
  const latest =
    detail.latest && typeof detail.latest === 'object'
      ? (detail.latest as Record<string, unknown>)
      : undefined;
  const asn = String(latest?.asn || '').trim();
  const asnName = String(latest?.asnName || '').trim();
  const hosting = [asn, asnName].filter(Boolean).join(' · ');
  return {
    status: 'ok',
    data: {
      found: detail.found === true,
      total: Number(detail.total || 0),
      classification: String(detail.classification || 'unknown'),
      verdictUnavailable: latest?.verdictUnavailable === true || detail.verdictUnavailable === true,
      searchWindowDays: searchWindowDays(detail),
      threatLevelUrlscan: String(peerSignals(payload, 'urlscan')?.threatLevel || ''),
      score: typeof latest?.score === 'number' ? latest.score : null,
      brands: stringList(latest?.brands),
      scannedAt: String(latest?.scannedAt || ''),
      title: String(latest?.title || ''),
      domain: String(latest?.domain || ''),
      pageUrl: String(latest?.pageUrl || ''),
      submittedUrl: String(latest?.submittedUrl || ''),
      redirected: String(latest?.redirected || ''),
      httpStatus: String(latest?.httpStatus || ''),
      categories: stringList(latest?.categories),
      tags: stringList(latest?.tags),
      ip: String(latest?.ip || ''),
      country: String(latest?.country || ''),
      hosting,
      server: String(latest?.server || ''),
      domainAgeDays:
        typeof latest?.domainAgeDays === 'number' ? latest.domainAgeDays : null,
      link: sanitizeUrlscanResultUrl(latest?.resultUrl),
    },
  };
}

function renderSection(
  sectionId: string,
  slice: PeerFactSlice,
  t: TranslateFn,
  _payload: SummaryPayloadLike,
  ctx: { profile: CopySummaryProfileId },
): string[] {
  if (slice.status !== 'ok' || !slice.data) return [];
  const data = slice.data;

  if (sectionId === 'urlscan.status') {
    if (data.found !== true) {
      return [
        t('summaryUrlscanNoDataWindow', {
          days: Number(data.searchWindowDays || DEFAULT_SEARCH_WINDOW_DAYS),
        }),
      ];
    }
    const lines = [
      t('summaryUrlscanFound', {
        total: Number(data.total || 0),
        classification: classificationLabel(String(data.classification || 'unknown'), t),
      }),
    ];
    if (data.verdictUnavailable) lines.push(`${peerDisplayName('urlscan')}: ${t('urlscanVerdictUnavailable')}`);
    if (ctx.profile === 'triage') {
      if (data.score != null && Number.isFinite(Number(data.score))) {
        const scoreLine = fieldLine(t, 'urlscanFieldScore', Number(data.score));
        if (scoreLine) lines.push(scoreLine);
      }
      if (data.threatLevelUrlscan) {
        lines.push(
          t('summaryPeerThreatLevel', {
            peer: peerDisplayName('urlscan'),
            level: localizedThreatLevel(String(data.threatLevelUrlscan), t),
          }),
        );
      }
    }
    return lines;
  }

  if (sectionId === 'urlscan.latest' && data.found === true) {
    const lines: string[] = [];
    const push = (key: string, value: string | number | null | undefined) => {
      const line = fieldLine(t, key, value);
      if (line) lines.push(line);
    };
    push('urlscanFieldScore', data.score as number | null);
    push('urlscanFieldBrands', data.brands as string);
    push('urlscanFieldScannedAt', data.scannedAt as string);
    push('urlscanFieldTitle', data.title as string);
    push('urlscanFieldDomain', data.domain as string);
    push('urlscanFieldPageUrl', data.pageUrl as string);
    push('urlscanFieldSubmittedUrl', data.submittedUrl as string);
    const submitted = String(data.submittedUrl || '');
    const page = String(data.pageUrl || '');
    if (submitted && page && submitted !== page) {
      push('urlscanFieldRedirect', (data.redirected as string) || page);
    } else {
      push('urlscanFieldRedirect', data.redirected as string);
    }
    push('urlscanFieldHttpStatus', data.httpStatus as string);
    push('urlscanFieldCategories', data.categories as string);
    push('urlscanFieldTags', data.tags as string);
    return lines;
  }

  if (sectionId === 'urlscan.hosting' && data.found === true) {
    const lines: string[] = [];
    const push = (key: string, value: string | number | null | undefined) => {
      const line = fieldLine(t, key, value);
      if (line) lines.push(line);
    };
    push('urlscanFieldIp', data.ip as string);
    push('urlscanFieldCountry', data.country as string);
    push('urlscanFieldHosting', data.hosting as string);
    push('urlscanFieldServer', data.server as string);
    if (data.domainAgeDays != null && Number.isFinite(Number(data.domainAgeDays))) {
      push(
        'urlscanFieldDomainAge',
        t(pluralKey('urlscanDaysValue', Number(data.domainAgeDays)), { days: Number(data.domainAgeDays) }),
      );
    }
    return lines;
  }

  if (sectionId === 'urlscan.link' && data.link) {
    return [t('summaryReportLink', { label: t('urlscanOpenShort'), link: String(data.link) })];
  }
  return [];
}

export const urlscanSummaryContributor: SummaryContributor = {
  id: 'urlscan',
  order: 25,
  applies: (kind) => URLSCAN_KINDS.has(String(kind)),
  sections: SECTIONS,
  contribute: (payload) => contribute(payload),
  renderSection,
};
