import { z } from 'zod';
import { makeProviderError } from '@/core/integrations/provider-error';
import { canonicalIp, detectIoc } from '@/core/ioc/detect';
import { sanitizeOtxReportUrl, type OtxResult } from '@/shared/integrations/otx';

const text = z.string().nullish();
const pulseSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{24}$/i), name: z.string(), description: text,
  author: z.object({ username: text }).nullish(), created: text, modified: text,
  tags: z.array(z.string()).nullish(),
  related_indicator_is_active: z.union([z.boolean(), z.literal(0), z.literal(1)]).nullish(),
});
const responseSchema = z.object({
  indicator: z.string(), type: z.string(),
  pulse_info: z.object({ count: z.number().int().nonnegative(), pulses: z.array(z.unknown()) }),
  validation: z.array(z.object({ source: text, name: text, message: text })).nullish(),
  country_name: text, asn: text,
});

/** Same indicator in another spelling: OTX expands IPv6 and percent-encodes URLs. */
function isSameIndicator(returned: string, requested: string): boolean {
  const got = detectIoc(returned);
  const want = detectIoc(requested);
  if (got.kind !== want.kind) return false;
  if (got.value === want.value) return true;
  if (got.kind === 'ip') return canonicalIp(got.value) === canonicalIp(want.value);
  return got.kind === 'url' && new URL(got.value).href === new URL(want.value).href;
}

/** OTX's zone-less timestamps are UTC (the official SDK applies UTC as well). */
export function otxDate(value: string | null | undefined): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/.test(value)) return '';
  const dateOnly = value.slice(0, 10);
  const day = Date.parse(dateOnly + 'T00:00:00Z');
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== dateOnly ||
    Number(value.slice(11, 13)) > 23) return '';
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value) ? value : value + 'Z';
  const ms = Date.parse(zoned);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
}

export function emptyOtxResult(indicator: string, indicatorType: string): OtxResult {
  return { ok: true, found: false, indicator, indicatorType, pulseCount: 0, pulses: [],
    validation: [], country: '', asn: '',
    reportUrl: sanitizeOtxReportUrl(`https://otx.alienvault.com/indicator/${indicatorType}/${encodeURIComponent(indicator)}`) };
}

export function parseOtxResponse(raw: unknown, indicator: string, indicatorType: string): OtxResult {
  const parsed = responseSchema.safeParse(raw);
  if (!parsed.success) throw makeProviderError('Unexpected OTX response', 'errorOtxMalformed');
  const row = parsed.data;
  // Refuse a mismatched response; URL paths and queries retain their case.
  const expectedType = indicatorType === 'file' ? detectIoc(indicator).hashType : indicatorType.toLowerCase();
  if (!isSameIndicator(row.indicator, indicator) || row.type.toLowerCase() !== expectedType?.toLowerCase()) {
    throw makeProviderError('Mismatched OTX indicator', 'errorOtxMalformed');
  }
  const seen = new Set<string>();
  const pulses: OtxResult['pulses'] = [];
  for (const rawPulse of row.pulse_info.pulses.slice(0, 50)) {
    const result = pulseSchema.safeParse(rawPulse);
    if (!result.success || seen.has(result.data.id)) continue;
    const pulse = result.data;
    seen.add(pulse.id);
    pulses.push({ id: pulse.id, name: pulse.name.slice(0, 200), description: (pulse.description || '').slice(0, 600),
      author: (pulse.author?.username || '').slice(0, 100),
      createdAt: otxDate(pulse.created), modifiedAt: otxDate(pulse.modified),
      tags: [...new Set(pulse.tags || [])].slice(0, 15).map(tag => tag.slice(0, 80)),
      active: pulse.related_indicator_is_active == null ? null : Boolean(pulse.related_indicator_is_active),
      reportUrl: sanitizeOtxReportUrl(`https://otx.alienvault.com/pulse/${pulse.id}`),
    });
    if (pulses.length === 10) break;
  }
  const pulseCount = Math.max(row.pulse_info.count, pulses.length);
  return { ...emptyOtxResult(indicator, indicatorType), found: pulseCount > 0, pulseCount, pulses,
    validation: [...new Set((row.validation || []).slice(0, 10).map(item =>
      (item.name || item.message || item.source || '').slice(0, 200)).filter(Boolean))],
    country: (row.country_name || '').slice(0, 100), asn: (row.asn || '').slice(0, 160),
  };
}
