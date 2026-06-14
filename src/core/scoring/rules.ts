// Skorlama motorunun uygulayacağı kural listesi; her kural sinyallere göre kısmi karar döner.

import type { IntegrationSignals, Verdict, Weights } from './types';

export type ScoringRule = (
  signals: IntegrationSignals,
  weights: Weights,
) => Partial<Verdict> | null;

export const rules: ScoringRule[] = [];
