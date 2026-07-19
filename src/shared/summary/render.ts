// Profil + fact bag → düz metin özet.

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
import { CORE_SUMMARY_SECTIONS } from './sections-core';

export type RenderCopySummaryOptions = {
  translate?: TranslateFn;
  config?: CopySummaryConfig | unknown;
  profile?: CopySummaryProfileId;
};

function renderCoreSection(
  sectionId: string,
  bag: SummaryFactBag,
  t: TranslateFn,
  profile: CopySummaryProfileId,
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
      lines.push(t('summaryThreatLevel', { level: core.threatLevel }));
    }
    if (profile === 'report') {
      for (const [peer, level] of Object.entries(core.peerLevels)) {
        if (level) {
          lines.push(
            t('summaryPeerThreatLevel', {
              peer: peer.toUpperCase(),
              level,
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
        lines.push(t('analysisFreshnessToday'));
      } else {
        lines.push(t('analysisFreshnessDays', { n: core.analysisDays }));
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

export function renderCopySummary(
  payload: unknown,
  opts: RenderCopySummaryOptions = {},
): string {
  ensureSummaryContributorsRegistered();
  const t: TranslateFn =
    typeof opts.translate === 'function' ? opts.translate : (key) => key;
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

  // Core (links en sonda — peer içeriğinden sonra)
  for (const sec of CORE_SUMMARY_SECTIONS) {
    if (sec.id === 'links') continue;
    if (!sectionAppliesToKind(sec, kind)) continue;
    if (!isSectionEnabled(config, profile, sec.id, kind)) continue;
    lines.push(...renderCoreSection(sec.id, bag, t, profile));
  }

  // Peer sections by contributor order (link grubu sonra)
  for (const contrib of getRegisteredSummaryContributors()) {
    if (!contrib.applies(kind)) continue;
    const slice = bag.byIntegration[contrib.id];
    if (!slice) continue;
    for (const sec of contrib.sections) {
      if (!sectionAppliesToKind(sec, kind)) continue;
      if (!isSectionEnabled(config, profile, sec.id, kind)) continue;
      const out = contrib.renderSection(sec.id, slice, t, p);
      if (sec.group === 'links') {
        deferredLinkLines.push(...out);
      } else {
        lines.push(...out);
      }
    }
  }

  lines.push(...deferredLinkLines);

  const linksSec = CORE_SUMMARY_SECTIONS.find((s) => s.id === 'links');
  if (
    linksSec &&
    sectionAppliesToKind(linksSec, kind) &&
    isSectionEnabled(config, profile, 'links', kind)
  ) {
    lines.push(...renderCoreSection('links', bag, t, profile));
  }

  return lines.filter((l) => String(l || '').trim()).join('\n');
}

/** @deprecated Use renderCopySummary — thin compatibility wrapper. */
export function buildSummaryLine(
  payload: unknown,
  translate?: TranslateFn,
  enabledFields?: Record<string, boolean> | null,
): string {
  // Legacy callers pass per-kind field map; map coarse flags onto triage profile.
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
    // When only ioc true in old test: identity on, rest off if explicitly false
    if (enabledFields.kind === false) {
      // keep identity if ioc true — rendered together; ok for tests
    }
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
