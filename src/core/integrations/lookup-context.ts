// Chrome-free peer lookup bağlamı.

import type { DetectedIoc } from '@/core/ioc/detect';

/** VT-özel (ISP) bayraklar — diğer peer'lar yok sayabilir. */
export interface VtLookupExtras {
  skipExtras?: boolean;
  skipPolling?: boolean;
}

export interface LookupContext {
  detected: DetectedIoc;
  signal?: AbortSignal;
  bypassCache?: boolean;
  /** VT-özel bayraklar (diğer entegrasyonlar kullanmaz). */
  vt?: VtLookupExtras;
  /** Plugin-özel / preset runtime ayarları */
  settings?: Record<string, unknown>;
}
