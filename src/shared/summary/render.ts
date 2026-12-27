// Profil + fact bag → düz metin özet.

import { pluralKey, uiLocale } from '@/i18n';
import { localizedIocKind, type TranslateFn } from './fields';
import { buildSummaryFacts } from './facts';
import { ensureSummaryContributorsRegistered } from './contributors/register-all';
import { getRegisteredSummaryContributors } from './contributors/registry';
import {
  buildDefaultCopySummaryConfig,
  isSectionEnabled,
  listAllSummarySections,
  sectionAppliesToKind,
} from './profiles';
import { normalizeCopySummaryConfig } from './config';
import type {
  CopySummaryConfig,
  CopySummaryProfileId,
  SummaryFactBag,
  SummaryPayloadLike,
} from './types';
import { CORE_SUMMARY_SECTIONS, DEFANG_SECTION_ID } from './sections-core';
import { localizedThreatLevel, peerDisplayName } from './threat-labels';
import { peerErrorLine } from './peer-error';
import { defangText } from '@/core/ioc/defang';
import { getPeerSlot, resolvePeerDetail } from '@/shared/scan/peer-slot-read';
import { coverageGaps, isIncompleteVerdict } from '@/shared/scan/coverage';
import { hasAnyPendingPeer } from '@/shared/scan/peer-status';

export type RenderCopySummaryOptions = {
  translate?: TranslateFn;
  config?: CopySummaryConfig | unknown;
  profile?: CopySummaryProfileId;
};

/**
 * One entry, one line. Page titles, pulse names and tags are written by third parties
 * (often the attacker): a line break in them could add a fake "Threat level: clean" row.
 */
function toSingleLine(line: unknown): string {
  return String(line || '')
    .replace(/\p{Bidi_Control}/gu, '')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim();
}

/** Hosts that peers print without a scheme and that must not turn into links. */
function hostsToDefang(payload: SummaryPayloadLike): string[] {
  const latest = resolvePeerDetail(payload, 'urlscan')?.latest as Record<string, unknown> | undefined;
  const candidates: unknown[] = [payload.ioc, latest?.domain, latest?.ip];
  for (const id of ['threatfox', 'urlhaus']) {
    const matches = resolvePeerDetail(payload, id)?.matches;
    if (Array.isArray(matches)) {
      candidates.push(...matches.map((m: { indicator?: unknown } | null) => m?.indicator));
    }
  }
  return candidates.flatMap((value) => {
    const raw = typeof value === 'string' ? value.trim() : '';
    if (!raw || raw.length > 2048) return [];
    try {
      return [new URL(raw.includes('://') ? raw : `http://${raw}`).hostname];
    } catch {
      return [];
    }
  });
}

function renderCoreSection(
  sectionId: string,
  bag: SummaryFactBag,
  t: TranslateFn,
  profile: CopySummaryProfileId,
  incomplete = false,
): string[] {
  const { core } = bag;
  const lines: string[] = [];
  if (sectionId === 'identity') {
    if (core.ioc) {
      lines.push(t('summaryIoc', { ioc: core.ioc }));
    }
    const kindLabel = localizedIocKind(String(core.iocKind), t);
    if (kindLabel) {
      lines.push(t('summaryType', { kind: kindLabel }));
    }
    return lines;
  }
  if (sectionId === 'verdict') {
    if (core.threatLevel) {
      lines.push(
        t('summaryThreatLevel', {
          level: incomplete ? t('threatIncomplete') : localizedThreatLevel(core.threatLevel, t),
        }),
      );
    }
    if (profile === 'report') {
      for (const [peer, level] of Object.entries(core.peerLevels)) {
        if (level) {
          lines.push(
            t('summaryPeerThreatLevel', {
              peer: peerDisplayName(peer),
              level: localizedThreatLevel(level, t),
            }),
          );
        }
      }
    }
    return lines;
  }
  if (sectionId === 'timestamps') {
    if (core.scannedAt) {
      lines.push(t('summaryTime', { time: core.scannedAt }));
    } else if (core.analysisDays != null) {
      if (core.analysisDays === 0) {
        lines.push(t('summaryVtAnalyzedToday'));
      } else {
        lines.push(t(pluralKey('summaryVtAnalyzedDays', core.analysisDays), { n: core.analysisDays }));
      }
    }
    return lines;
  }
  if (sectionId === 'links') {
    for (const link of core.links) {
      lines.push(t('summaryReportLink', { label: t(link.labelKey), link: link.href }));
    }
    return lines;
  }
  return lines;
}

/** Always printed: a ticket must show how old the result is and what is missing from it. */
function coverageLines(payload: SummaryPayloadLike, bag: SummaryFactBag, t: TranslateFn): string[] {
  const { expired, stopped, vtNotAsked } = coverageGaps(payload);
  const names = (ids: readonly string[]): string => ids.map(peerDisplayName).join(', ');
  const at = bag.core.completedAt;
  return [
    at
      ? t('summaryScannedAt', {
          time: new Date(at).toLocaleString(uiLocale(), {
            dateStyle: 'medium',
            timeStyle: 'short',
          }) + ` (${utcOffset(at)})`,
        })
      : '',
    stopped.length ? t('summaryNotCompleted', { sources: names(stopped) }) : '',
    expired.length ? t('summaryKeysExpired', { sources: names(expired) }) : '',
    vtNotAsked ? t('summaryVtNotAsked') : '',
  ].filter(Boolean);
}

/** The reader of a ticket may sit in another time zone. */
function utcOffset(at: number): string {
  const minutes = -new Date(at).getTimezoneOffset();
  const rest = Math.abs(minutes) % 60;
  return `UTC${minutes < 0 ? '-' : '+'}${Math.floor(Math.abs(minutes) / 60)}${rest ? `:${String(rest).padStart(2, '0')}` : ''}`;
}

function appendPeerSections(
  lines: string[],
  deferredLinkLines: string[],
  payload: SummaryPayloadLike,
  bag: SummaryFactBag,
  config: CopySummaryConfig,
  profile: CopySummaryProfileId,
  kind: string,
  t: TranslateFn,
): void {
  for (const contrib of getRegisteredSummaryContributors()) {
    if (!contrib.applies(kind)) continue;
    const slice = bag.byIntegration[contrib.id];
    if (!slice) continue;

    let peerErrorEmitted = false;

    for (const sec of contrib.sections) {
      if (!sectionAppliesToKind(sec, kind)) continue;
      if (!isSectionEnabled(config, profile, sec.id, kind)) continue;

      if (
        (slice.status === 'error' || slice.error === 'vt_unavailable') &&
        !peerErrorEmitted
      ) {
        const out = [peerErrorLine(contrib.id, t, getPeerSlot(payload, contrib.id))];
        if (sec.group === 'links') {
          deferredLinkLines.push(...out);
        } else {
          lines.push(...out);
        }
        peerErrorEmitted = true;
        continue;
      }

      if (slice.status === 'disabled' || slice.status === 'skipped') {
        continue;
      }

      const out = contrib.renderSection(sec.id, slice, t, payload, { profile });
      if (sec.group === 'links') {
        deferredLinkLines.push(...out);
      } else {
        lines.push(...out);
      }
    }
  }
}

export function renderCopySummary(
  payload: unknown,
  opts: RenderCopySummaryOptions = {},
): string {
  ensureSummaryContributorsRegistered();
  const translate: TranslateFn =
    typeof opts.translate === 'function' ? opts.translate : (key) => key;
  // Report links go to the providers themselves and stay clickable when defanging.
  const reportLinkLines = new Set<string>();
  const t: TranslateFn = (key, vars) => {
    const text = translate(key, vars);
    if (key === 'summaryReportLink') reportLinkLines.add(text);
    return text;
  };
  const config = normalizeCopySummaryConfig(
    opts.config ?? buildDefaultCopySummaryConfig(),
  );
  const profile: CopySummaryProfileId =
    opts.profile === 'report' || opts.profile === 'triage'
      ? opts.profile
      : config.activeProfile;

  const bag = buildSummaryFacts(payload);
  const p =
    payload && typeof payload === 'object'
      ? (payload as SummaryPayloadLike)
      : ({} as SummaryPayloadLike);
  const kind = String(p.iocKind || bag.core.iocKind || '');

  const lines: string[] = [];
  const deferredLinkLines: string[] = [];
  const level = bag.core.threatLevel;
  const incomplete = (!level || level === 'unknown') && isIncompleteVerdict(p);

  if (hasAnyPendingPeer(p)) {
    lines.push(t('summaryPeersPending'));
  }

  for (const sec of CORE_SUMMARY_SECTIONS) {
    if (sec.id === 'links') continue;
    if (!sectionAppliesToKind(sec, kind)) continue;
    if (!isSectionEnabled(config, profile, sec.id, kind)) continue;
    lines.push(...renderCoreSection(sec.id, bag, t, profile, incomplete));
  }
  lines.push(...coverageLines(p, bag, t));

  appendPeerSections(lines, deferredLinkLines, p, bag, config, profile, kind, t);

  lines.push(...deferredLinkLines);

  const linksSec = CORE_SUMMARY_SECTIONS.find((s) => s.id === 'links');
  if (
    linksSec &&
    sectionAppliesToKind(linksSec, kind) &&
    isSectionEnabled(config, profile, 'links', kind)
  ) {
    lines.push(...renderCoreSection('links', bag, t, profile));
  }

  const hosts = isSectionEnabled(config, profile, DEFANG_SECTION_ID, kind) ? hostsToDefang(p) : null;
  return lines
    .map((line) => {
      const text = toSingleLine(line);
      return hosts && !reportLinkLines.has(line) ? defangText(text, hosts) : text;
    })
    .filter(Boolean)
    .join('\n');
}

/** @deprecated Use renderCopySummary — thin compatibility wrapper. */
export function buildSummaryLine(
  payload: unknown,
  translate?: TranslateFn,
  enabledFields?: Record<string, boolean> | null,
): string {
  if (enabledFields) {
    const config = buildDefaultCopySummaryConfig();
    const triage = { ...config.profiles.triage };
    if (enabledFields.ioc === false && enabledFields.kind === false) {
      triage.identity = false;
    }
    if (enabledFields.threatLevel === false) triage.verdict = false;
    if (enabledFields.vt === false && enabledFields.detectionRatio === false) {
      triage['vt.detections'] = false;
    }
    if (enabledFields.reputation === false) triage['vt.reputation'] = false;
    if (
      enabledFields.suggestedThreat === false &&
      enabledFields.tags === false &&
      enabledFields.distinctLabels === false
    ) {
      triage['vt.context'] = false;
    }
    if (enabledFields.abuseScore === false) triage['abuse.score'] = false;
    if (enabledFields.abuseReports === false) triage['abuse.reports'] = false;
    if (enabledFields.mitre === false) triage['vt.mitre'] = false;
    if (enabledFields.time === false) triage.timestamps = false;
    if (enabledFields.reportLink === false) triage.links = false;
    if (enabledFields.vt === false) {
      triage['vt.detections'] = false;
    }
    config.profiles.triage = triage;
    config.activeProfile = 'triage';
    return renderCopySummary(payload, { translate, config, profile: 'triage' });
  }
  return renderCopySummary(payload, { translate, profile: 'triage' });
}

export { listAllSummarySections };
