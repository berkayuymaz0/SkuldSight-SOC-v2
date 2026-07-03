// VT ve AbuseIPDB sinyallerinin skorlama motorundaki varsayılan ağırlık katsayıları.

import type { Weights } from './types';

export const DEFAULT_WEIGHTS: Weights = {
  vt: {
    malicious: 1,
    suspicious: 0.5,
    reputation: 0.1,
  },
  abuse: {
    score: 1,
    reports: 0.1,
  },
  usom: {
    listed: 1,
    criticality: 0.15,
  },
};
