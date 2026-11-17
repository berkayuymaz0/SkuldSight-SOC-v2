// Normalized OTX context; pulse membership is not a malware verdict.
export interface OtxPulse {
  id: string;
  name: string;
  description: string;
  author: string;
  createdAt: string;
  modifiedAt: string;
  tags: string[];
  active: boolean | null;
  reportUrl: string;
}

export interface OtxResult {
  ok: true;
  found: boolean;
  indicator: string;
  indicatorType: string;
  pulseCount: number;
  pulses: OtxPulse[];
  validation: string[];
  country: string;
  asn: string;
  reportUrl: string;
}

/** Context availability is informational and is separate from a risk verdict. */
export function hasOtxContext(detail: Record<string, unknown> | undefined): boolean {
  return detail?.ok === true && detail.found === true;
}

export function sanitizeOtxReportUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'otx.alienvault.com' &&
      !url.username && !url.password && !url.port && !url.search && !url.hash &&
      /^\/(?:pulse\/[a-f0-9]{24}|indicator\/(?:IPv4|IPv6|domain|url|file)\/[^/]+)\/?$/i.test(url.pathname)
      ? url.href : '';
  } catch {
    return '';
  }
}
