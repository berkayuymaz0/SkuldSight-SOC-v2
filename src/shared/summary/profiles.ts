// Section catalog merge + built-in profile flags.

import type { IocKindId } from '@/shared/integrations/catalog';
import { CORE_SUMMARY_SECTIONS } from './sections-core';
import { ensureSummaryContributorsRegistered } from './contributors/register-all';
import { getRegisteredSummaryContributors } from './contributors/registry';
import type {
  CopySummaryConfig,
  CopySummaryProfileId,
  SummarySectionDef,
} from './types';

export function listAllSummarySections(): SummarySectionDef[] {
  ensureSummaryContributorsRegistered();
  const out: SummarySectionDef[] = [...CORE_SUMMARY_SECTIONS];
  for (const c of getRegisteredSummaryContributors()) {
    out.push(...c.sections);
  }
  return out;
}

export function buildDefaultProfileFlags(
  profile: CopySummaryProfileId,
): Record<string, boolean> {
  const flags: Record<string, boolean> = {};
  for (const s of listAllSummarySections()) {
    flags[s.id] = s.defaultOn[profile] === true;
  }
  return flags;
}

export function buildDefaultCopySummaryConfig(): CopySummaryConfig {
  return {
    version: 2,
    activeProfile: 'triage',
    profiles: {
      triage: buildDefaultProfileFlags('triage'),
      report: buildDefaultProfileFlags('report'),
    },
  };
}

/** Section applies to this IoC kind? */
export function sectionAppliesToKind(
  section: SummarySectionDef,
  kind: IocKindId | string,
): boolean {
  if (!section.appliesTo || section.appliesTo.length === 0) {
    return true;
  }
  return section.appliesTo.includes(kind as IocKindId);
}

export function isSectionEnabled(
  config: CopySummaryConfig,
  profile: CopySummaryProfileId,
  sectionId: string,
  kind?: IocKindId | string,
): boolean {
  const override =
    kind && config.kindOverrides?.[kind as IocKindId]?.[sectionId];
  if (typeof override === 'boolean') {
    return override;
  }
  const flags = config.profiles[profile];
  if (flags && typeof flags[sectionId] === 'boolean') {
    return flags[sectionId] === true;
  }
  // Unknown section: check catalog default
  const sec = listAllSummarySections().find((s) => s.id === sectionId);
  return sec ? sec.defaultOn[profile] === true : false;
}
