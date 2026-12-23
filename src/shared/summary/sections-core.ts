// Core (entegrasyondan bağımsız) summary bölümleri.

import type { SummarySectionDef } from './types';

export const DEFANG_SECTION_ID = 'defang';

export const CORE_SUMMARY_SECTIONS: readonly SummarySectionDef[] = [
  {
    id: 'identity',
    group: 'identity',
    labelKey: 'optCopySectionIdentity',
    defaultOn: { triage: true, report: true },
  },
  {
    // Output format rather than a section: applied to the finished lines in render.ts.
    id: DEFANG_SECTION_ID,
    group: 'identity',
    labelKey: 'optCopySectionDefang',
    defaultOn: { triage: true, report: true },
  },
  {
    id: 'verdict',
    group: 'verdict',
    labelKey: 'optCopySectionVerdict',
    defaultOn: { triage: true, report: true },
  },
  {
    id: 'timestamps',
    group: 'context',
    labelKey: 'optCopySectionTimestamps',
    defaultOn: { triage: false, report: true },
  },
  {
    id: 'links',
    group: 'links',
    labelKey: 'optCopySectionLinks',
    defaultOn: { triage: true, report: true },
  },
] as const;
