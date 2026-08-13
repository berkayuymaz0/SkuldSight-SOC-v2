// Summary contributor registry — peer card registry ile aynı fikir.

import type { IocKindId } from '@/shared/integrations/catalog';
import type {
  PeerFactSlice,
  SummaryPayloadLike,
  SummarySectionDef,
} from '../types';
import type { TranslateFn } from '../fields';

export type SummaryContributeCtx = { kind: IocKindId | string };

export type SummaryRenderSectionCtx = {
  profile: import('../types').CopySummaryProfileId;
};

export type SummaryContributor = {
  id: string;
  order: number;
  applies: (kind: IocKindId | string) => boolean;
  sections: SummarySectionDef[];
  contribute: (payload: SummaryPayloadLike, ctx: SummaryContributeCtx) => PeerFactSlice;
  renderSection: (
    sectionId: string,
    slice: PeerFactSlice,
    t: TranslateFn,
    payload: SummaryPayloadLike,
    ctx: SummaryRenderSectionCtx,
  ) => string[];
};

const REGISTRY = new Map<string, SummaryContributor>();

export function registerSummaryContributor(contributor: SummaryContributor): void {
  REGISTRY.set(contributor.id, contributor);
}

export function getRegisteredSummaryContributors(): SummaryContributor[] {
  return [...REGISTRY.values()].sort((a, b) => a.order - b.order);
}

/** Test helper — registry’yi sıfırlar. */
export function clearSummaryContributorsForTests(): void {
  REGISTRY.clear();
}
