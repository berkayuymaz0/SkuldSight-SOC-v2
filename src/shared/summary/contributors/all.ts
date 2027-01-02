// Single SoT for dual summary register (services kit + Chrome-free UI/content).

import { abuseSummaryContributor } from './abuse';
import { abusechSummaryContributors } from './abusech';
import { keylessSummaryContributors } from './keyless';
import { otxSummaryContributor } from './otx';
import type { SummaryContributor } from './registry';
import { urlscanSummaryContributor } from './urlscan';
import { usomSummaryContributor } from './usom';
import { vtSummaryContributor } from './vt';

/** All peer summary contributors — imported by both register-all paths. */
export const ALL_SUMMARY: readonly SummaryContributor[] = [
  otxSummaryContributor,
  ...abusechSummaryContributors,
  vtSummaryContributor,
  abuseSummaryContributor,
  urlscanSummaryContributor,
  usomSummaryContributor,
  ...keylessSummaryContributors,
];
