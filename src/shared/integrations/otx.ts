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

/** `/general` lists at most 50 pulses and reports that as the count. */
const OTX_PULSE_COUNT_CAP = 50;

/** Pulse count for display; the capped value means "at least". */
export function otxPulseCountText(detail: Record<string, unknown> | undefined): string {
  const count = Number(detail?.pulseCount) || 0;
  return count === OTX_PULSE_COUNT_CAP ? `${count}+` : String(count);
}

export function sanitizeOtxReportUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'otx.alienvault.com' &&
      !url.username && !url.password && !url.port && !url.search && !url.hash &&
      /^\/(?:pulse\/[a-f0-9]{24}|indicator\/(?:IPv4|IPv6|domain|hostname|url|file)\/[^/]+)\/?$/i.test(url.pathname)
      ? url.href : '';
  } catch {
    return '';
  }
}
