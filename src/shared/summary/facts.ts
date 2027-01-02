// SummaryFactBag — core + peer contributor merge.

import type { IocKindId } from '@/shared/integrations/catalog';
import {
  peerSignals,
  resolveAbuseDetail,
  resolveUsomDetail,
  resolveVtDetails,
  resolveVtUiField,
} from '@/shared/scan/peer-slot-read';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';
import { usomThreatFromLookup } from '@/shared/feeds/usom-address';
import { ensureSummaryContributorsRegistered } from './contributors/register-all';
import { getRegisteredSummaryContributors } from './contributors/registry';
import type { CoreFactBag, SummaryFactBag, SummaryPayloadLike } from './types';

function sanitizeVtPermalink(raw: unknown): string {
  const href = String(raw ?? '').trim();
  if (!href) return '';
  try {
    const u = new URL(href);
    if (
      u.protocol !== 'https:' ||
      u.hostname !== 'www.virustotal.com' ||
      u.username ||
      u.password ||
      u.port
    ) {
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
    if (
      u.protocol !== 'https:' ||
      u.hostname !== 'www.abuseipdb.com' ||
      u.username ||
      u.password ||
      u.port
    ) {
      return '';
    }
    if (!u.pathname.startsWith('/check/')) return '';
    return u.href;
  } catch {
    return '';
  }
}

function extractCore(payload: SummaryPayloadLike): CoreFactBag {
  const kind = String(payload.iocKind || '');
  const links: CoreFactBag['links'] = [];
  const vtLink = sanitizeVtPermalink(
    resolveVtUiField<string>(payload, 'permalink') ?? payload.permalink,
  );
  if (vtLink) {
    links.push({ id: 'vt', labelKey: 'openReportShort', href: vtLink });
  }
  const abuse = resolveAbuseDetail(payload);
  const abuseLink = sanitizeAbuseUrl(abuse?.abuseLink);
  if (abuseLink) {
    links.push({ id: 'abuse', labelKey: 'panelAbuseOpenShort', href: abuseLink });
  }
  // USOM portal link omitted from core unless we have a safe URL builder here;
  // usom match id can appear in usom.match section text.

  const peerLevels: Record<string, string> = {};
  const legacyLevels: Record<string, string | undefined> = {
    vt: payload.threatLevelVt || resolveVtUiField<string>(payload, 'threatLevelVt'),
    abuse: payload.threatLevelAbuse,
    usom: payload.threatLevelUsom,
  };
  for (const contributor of getRegisteredSummaryContributors()) {
    if (!contributor.applies(kind)) continue;
    const status = peerSlotStatus(payload, contributor.id);
    if ((status && status !== 'ok') || isPeerPending(payload, contributor.id)) continue;
    let level = peerSignals(payload, contributor.id)?.threatLevel || legacyLevels[contributor.id];
    if (contributor.id === 'usom') {
      const usom = resolveUsomDetail(payload);
      if (usom?.ok === true && typeof usom.listed === 'boolean') level = usomThreatFromLookup(usom);
    }
    if (level) peerLevels[contributor.id] = String(level);
  }

  let scannedAt: string | null = null;
  const freshness = resolveVtUiField<{ days?: number | null }>(payload, 'analysisFreshness');
  const days = freshness?.days ?? payload.analysisFreshness?.days;
  // Prefer detailLastAnalysis when present; otherwise relative age via analysisDays in render.
  const details = resolveVtDetails(payload) || payload.details;
  if (Array.isArray(details)) {
    const row = details.find((r) => r.id === 'detailLastAnalysis');
    if (row?.value != null && String(row.value).trim()) {
      scannedAt = String(row.value).trim();
    }
  }

  return {
    ioc: payload.ioc ? String(payload.ioc) : '',
    iocKind: (kind as IocKindId) || kind,
    threatLevel: payload.threatLevel ? String(payload.threatLevel).trim() : '',
    scannedAt,
    completedAt: Number(payload.savedAt) || Number(payload.ts) || null,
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
