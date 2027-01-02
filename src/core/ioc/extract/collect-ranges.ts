// Sayfa metninden IoC aralıklarını extractor registry ile çakışmasız toplar.

import { insertOccupiedSorted, overlapsAny } from '@/core/ioc/text';
import { refangTextWithMap } from '@/core/ioc/normalize';
import { DEFAULT_EXTRACTORS } from './registry';
import type {
  ContentIocKind,
  ExtractContext,
  IocCandidate,
  IocExtractor,
  IocRange,
} from './types';

function mapCandidateToOriginal(
  candidate: IocCandidate,
  ctx: ExtractContext,
): IocCandidate {
  const { start, end } = ctx.toOriginalRange(candidate.start, candidate.end);
  return {
    ...candidate,
    start,
    end,
    display: ctx.original.slice(start, end),
  };
}

/** Metin parçasındaki URL, IP, domain ve dosya hash aralıklarını çakışmasız biçimde toplar. */
export function collectIocRanges(
  original: string,
  registry: IocExtractor[] = DEFAULT_EXTRACTORS,
): IocRange[] {
  const refangMap = refangTextWithMap(original);
  const ctx: ExtractContext = {
    text: refangMap.text,
    original,
    occupied: [],
    toOriginalRange: refangMap.toOriginalRange.bind(refangMap),
  };
  const out: IocRange[] = [];
  const sorted = [...registry].sort((a, b) => a.priority - b.priority);

  for (const extractor of sorted) {
    for (const raw of extractor.findCandidates(ctx)) {
      const candidate = mapCandidateToOriginal(raw, ctx);
      if (!extractor.validate(candidate, ctx)) {
        continue;
      }
      if (overlapsAny(candidate, ctx.occupied)) {
        continue;
      }
      insertOccupiedSorted(ctx.occupied, {
        start: candidate.start,
        end: candidate.end,
      });
      if (extractor.scannable) {
        out.push({
          start: candidate.start,
          end: candidate.end,
          value: candidate.value,
          kind: extractor.kind as ContentIocKind,
          display: candidate.display,
        });
      }
    }
  }

  return out.sort((a, b) => a.start - b.start);
}
