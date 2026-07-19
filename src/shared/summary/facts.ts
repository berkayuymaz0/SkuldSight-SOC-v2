// SummaryFactBag — core + peer contributor merge.

import type { IocKindId } from '@/shared/integrations/catalog';
import { ensureSummaryContributorsRegistered } from './contributors/register-all';
import { getRegisteredSummaryContributors } from './contributors/registry';
import type { CoreFactBag, SummaryFactBag, SummaryPayloadLike } from './types';

function sanitizeVtPermalink(raw: unknown): string {
  const href = String(raw ?? '').trim();
  if (!href) return '';
  try {
    const u = new URL(href);
    if (u.protocol !== 'https:' || !u.hostname.endsWith('virustotal.com')) {
      return '';
    }
    return u.href;
  } catch {
    return '';
  }
}

function sanitizeAbuseUrl(raw: unknown): string {
  const href = String(raw ?? '').trim();
  if (!href) return '';
  try {
    const u = new URL(href);
    if (u.protocol !== 'https:' || u.hostname !== 'www.abuseipdb.com') return '';
    if (!u.pathname.startsWith('/check/')) return '';
    return u.href;
  } catch {
    return '';
  }
}

function extractCore(payload: SummaryPayloadLike): CoreFactBag {
  const kind = String(payload.iocKind || '');
  const links: CoreFactBag['links'] = [];
  const vtLink = sanitizeVtPermalink(payload.permalink);
  if (vtLink) {
    links.push({ id: 'vt', labelKey: 'openReportShort', href: vtLink });
  }
  const abuseLink = sanitizeAbuseUrl(payload.abuseipdb?.abuseLink);
  if (abuseLink) {
    links.push({ id: 'abuse', labelKey: 'panelAbuseOpenShort', href: abuseLink });
  }
  // USOM portal link omitted from core unless we have a safe URL builder here;
  // usom match id can appear in usom.match section text.

  const peerLevels: Record<string, string> = {};
  if (payload.threatLevelVt) peerLevels.vt = String(payload.threatLevelVt);
  if (payload.threatLevelAbuse) peerLevels.abuse = String(payload.threatLevelAbuse);
  if (payload.threatLevelUsom) peerLevels.usom = String(payload.threatLevelUsom);

  let scannedAt: string | null = null;
  const days = payload.analysisFreshness?.days;
  if (days != null && Number.isFinite(Number(days))) {
    // Prefer relative age; absolute scan timestamp often absent on flat payload.
    scannedAt = null;
  }
  // detailLastAnalysis if present
  if (Array.isArray(payload.details)) {
    const row = payload.details.find((r) => r.id === 'detailLastAnalysis');
    if (row?.value != null && String(row.value).trim()) {
      scannedAt = String(row.value).trim();
    }
  }

  return {
    ioc: payload.ioc ? String(payload.ioc) : '',
    iocKind: (kind as IocKindId) || kind,
    threatLevel: payload.threatLevel ? String(payload.threatLevel) : 'neutral',
    scannedAt,
    analysisDays:
      days != null && Number.isFinite(Number(days)) ? Number(days) : null,
    peerLevels,
    links,
  };
}

export function buildSummaryFacts(payload: unknown): SummaryFactBag {
  ensureSummaryContributorsRegistered();
  const p =
    payload && typeof payload === 'object'
      ? (payload as SummaryPayloadLike)
      : ({} as SummaryPayloadLike);
  const core = extractCore(p);
  const byIntegration: SummaryFactBag['byIntegration'] = {};
  const kind = String(p.iocKind || '');
  for (const c of getRegisteredSummaryContributors()) {
    if (!c.applies(kind)) continue;
    byIntegration[c.id] = c.contribute(p, { kind });
  }
  return { core, byIntegration };
}
