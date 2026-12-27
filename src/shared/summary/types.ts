// Copy-summary v2 — config, section ve profil tipleri.

import type { IocKindId } from '@/shared/integrations/catalog';

export type CopySummaryProfileId = 'triage' | 'report';

export type SummarySectionGroup =
  | 'identity'
  | 'verdict'
  | 'sources'
  | 'context'
  | 'artifacts'
  | 'links';

export type SummarySectionDef = {
  id: string;
  group: SummarySectionGroup;
  labelKey: string;
  /** IoC kinds this section can apply to; empty = all */
  appliesTo?: readonly IocKindId[];
  defaultOn: { triage: boolean; report: boolean };
};

export type PeerFactSlice = {
  status?: string;
  error?: string;
  data?: Record<string, unknown>;
};

export type CoreFactBag = {
  ioc: string;
  iocKind: IocKindId | string;
  /** Empty when aggregate threat level is absent on payload. */
  threatLevel: string;
  /** VirusTotal's own last analysis, not this scan. */
  scannedAt: string | null;
  /** When this scan finished (epoch ms); null on payloads that never carried it. */
  completedAt: number | null;
  analysisDays: number | null;
  peerLevels: Record<string, string>;
  links: { id: string; labelKey: string; href: string }[];
};

export type SummaryFactBag = {
  core: CoreFactBag;
  byIntegration: Record<string, PeerFactSlice>;
};

export type CopySummaryConfig = {
  version: 2;
  activeProfile: CopySummaryProfileId;
  profiles: {
    triage: Record<string, boolean>;
    report: Record<string, boolean>;
  };
};

export type SummaryPayloadLike = {
  ok?: boolean;
  ioc?: string;
  iocKind?: string;
  /** Set on a result reopened from history. */
  savedAt?: number;
  ts?: number;
  threatLevel?: string;
  threatLevelVt?: string;
  threatLevelAbuse?: string;
  threatLevelUsom?: string;
  reputation?: unknown;
  permalink?: string;
  vtUnavailable?: boolean;
  stats?: {
    malicious?: number;
    suspicious?: number;
    undetected?: number;
    harmless?: number;
  };
  threatContext?: {
    suggestedLabel?: string;
    popularNames?: Array<{ value?: string }>;
    distinctLabels?: Array<{ label?: string; count?: number }>;
  };
  details?: Array<{ id: string; value?: unknown }>;
  hero?: { tagChips?: Array<{ value?: string }> };
  mitreTechniques?: { ids?: string[] };
  sandboxVerdicts?: Array<{
    name?: string;
    category?: string;
    malwareNames?: string[];
  }>;
  engineBreakdown?: {
    engines?: Array<{ engine?: string; category?: string; result?: string }>;
  };
  analysisFreshness?: { days?: number | null; stale?: boolean };
  abuseipdb?: {
    ok?: boolean;
    score?: number;
    totalReports?: number;
    lastReportedAt?: string;
    abuseLink?: string;
    error?: string;
    categoryBreakdown?: Array<{ categoryName?: string; name?: string; count?: number }>;
  };
  usom?: {
    ok?: boolean;
    listed?: boolean;
    match?: Record<string, unknown>;
    error?: string;
    errorKey?: string;
    errorVars?: Record<string, string | number>;
  };
  peerSlots?: Record<
    string,
    {
      status?: string;
      signals?: unknown;
      detail?: unknown;
      error?: string;
      errorKey?: string;
      errorVars?: Record<string, string | number>;
    }
  >;
  presentation?: {
    cards?: Array<{
      id: string;
      status?: string;
      signals?: unknown;
      detail?: unknown;
      error?: string;
      errorKey?: string;
      errorVars?: Record<string, string | number>;
    }>;
  };
  /** Streaming: hâlâ beklenen peer id'leri. */
  pendingPeers?: string[];
  /** Streaming / legacy Phase B — pending peer kartları loading gösterebilir. */
  asyncPeersPending?: boolean;
};
