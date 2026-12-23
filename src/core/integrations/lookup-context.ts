// Chrome-free peer lookup bağlamı.

import type { DetectedIoc } from '@/core/ioc/detect';

import type { IntegrationLookupResult } from './lookup-result';

/** VT-özel (ISP) bayraklar — diğer peer'lar yok sayabilir. */
export interface VtLookupExtras {
  skipExtras?: boolean;
  skipPolling?: boolean;
}

export interface LookupContext {
  detected: DetectedIoc;
  signal?: AbortSignal;
  /** VT-özel bayraklar (diğer entegrasyonlar kullanmaz). */
  vt?: VtLookupExtras;
  /** Plugin-özel / preset runtime ayarları */
  settings?: Record<string, unknown>;
  /** Epoch ms at which the caller gives up on this lookup; plan optional work to end before it. */
  deadlineAt?: number;
  /**
   * Report a usable result before slow optional enrichment finishes. The returned
   * result still replaces it, so call it only once the verdict itself is final.
   */
  onPartial?: (result: IntegrationLookupResult) => void;
}
