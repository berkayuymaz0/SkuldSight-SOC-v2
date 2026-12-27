// Şablon seçimi, doğrulama ve sorgu üretimi (saf, Chrome bağımsız).

import { canonicalIp } from '@/core/ioc/detect';

import { escapeSiemValue } from './escape';
import {
  buildSiemQuery,
  DEFAULT_SIEM_TEMPLATES,
  SIEM_KINDS,
  SIEM_PLATFORMS,
  type SiemKind,
  type SiemPlatform,
  type SiemTemplateOverrides,
} from './templates';

export const MAX_SIEM_TEMPLATE_LEN = 8_000;

export function isSiemPlatform(value: unknown): value is SiemPlatform {
  return (SIEM_PLATFORMS as readonly unknown[]).includes(value);
}

export function isSiemKind(value: unknown): value is SiemKind {
  return (SIEM_KINDS as readonly unknown[]).includes(value);
}

export type SiemTemplateProblem = 'missing-ioc' | 'unquoted' | 'too-long' | 'unknown-placeholder';

export const SIEM_PLACEHOLDERS = ['ioc', 'host', 'hashField', 'days', 'date', 'uuid'] as const;

export const DEFAULT_SIEM_DAYS = 7;
export const MAX_SIEM_DAYS = 365;

/** How far back the built-in queries look. */
export function normalizeSiemDays(raw: unknown): number {
  const days = typeof raw === 'number' ? Math.round(raw) : NaN;
  return days >= 1 && days <= MAX_SIEM_DAYS ? days : DEFAULT_SIEM_DAYS;
}

/** Quotes that protect a value on each platform. */
export const SIEM_QUOTES: Record<SiemPlatform, readonly string[]> = {
  kql: ['"', "'"],
  sentinel: ['"', "'"],
  spl: ['"'],
  sigma: ["'"],
  aql: ["'"],
};

/** True when an odd number of the platform's quotes stands before the position on its line. */
function isQuotedAt(platform: SiemPlatform, template: string, index: number): boolean {
  const before = template.slice(template.lastIndexOf('\n', index) + 1, index);
  const open = SIEM_QUOTES[platform].filter((quote) => before.split(quote).length % 2 === 0);
  // KQL's @'…' takes a backslash literally, so an escaped quote would still end it.
  return open.length > 0 && open.every((quote) => before[before.lastIndexOf(quote) - 1] !== '@');
}

/**
 * Null when the template can be saved. A URL can hold any punctuation, so it is only safe
 * inside a quoted string; addresses, domains and hashes are plain tokens.
 */
export function siemTemplateProblem(
  platform: SiemPlatform,
  kind: SiemKind,
  template: string,
): SiemTemplateProblem | null {
  if (template.length > MAX_SIEM_TEMPLATE_LEN) {
    return 'too-long';
  }
  const uses = [...template.matchAll(/\{\{(?:ioc|host)\}\}/g)];
  if (!uses.length) {
    return 'missing-ioc';
  }
  if (kind === 'url' && uses.some((use) => !isQuotedAt(platform, template, use.index))) {
    return 'unquoted';
  }
  return unknownSiemPlaceholder(template) ? 'unknown-placeholder' : null;
}

/** The first `{{name}}` that would stay in the query as it is, or ''. */
export function unknownSiemPlaceholder(template: string): string {
  const names = [...template.matchAll(/\{\{\s*([^{}]*?)\s*\}\}/g)];
  return names.find(([whole, name]) =>
    !(SIEM_PLACEHOLDERS as readonly string[]).includes(name!) || whole !== `{{${name}}}`)?.[0] ?? '';
}

/** Keeps only usable templates that differ from the built-in ones. */
export function normalizeSiemOverrides(raw: unknown): SiemTemplateOverrides {
  const out: SiemTemplateOverrides = {};
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  for (const platform of SIEM_PLATFORMS) {
    const kinds = source[platform];
    if (!kinds || typeof kinds !== 'object') {
      continue;
    }
    for (const kind of SIEM_KINDS) {
      const template = (kinds as Record<string, unknown>)[kind];
      if (
        typeof template === 'string' &&
        template !== DEFAULT_SIEM_TEMPLATES[platform][kind] &&
        // Saved before unknown placeholders were refused: such a template stays the user's.
        [null, 'unknown-placeholder'].includes(siemTemplateProblem(platform, kind, template))
      ) {
        (out[platform] ??= {})[kind] = template;
      }
    }
  }
  return out;
}

export function siemTemplateFor(
  overrides: SiemTemplateOverrides,
  platform: SiemPlatform,
  kind: SiemKind,
): string {
  return overrides[platform]?.[kind] ?? DEFAULT_SIEM_TEMPLATES[platform][kind];
}

function hashField(value: string): string {
  if (value.length === 32) {
    return 'MD5';
  }
  return value.length === 40 ? 'SHA1' : 'SHA256';
}

/** Host name of a URL; every other indicator stands for itself. */
function hostOf(kind: SiemKind, value: string): string {
  if (kind !== 'url') {
    return value;
  }
  try {
    return new URL(value).hostname.replace(/^\[|\]$/g, '') || value;
  } catch {
    return value;
  }
}

function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export interface SiemRenderInput {
  platform: SiemPlatform;
  kind: SiemKind;
  /** The real value, not the defanged one. */
  ioc: string;
  template: string;
  /** How far back `{{days}}` looks. */
  days?: number;
  now?: Date;
  uuid?: string;
}

export function renderSiemQuery(input: SiemRenderInput): string {
  const { platform, kind, now = new Date(), uuid = crypto.randomUUID() } = input;
  // Logs hold the short form of an IPv6 address.
  const ioc = kind === 'file' ? input.ioc.toLowerCase() : kind === 'ip' ? canonicalIp(input.ioc) : input.ioc;
  let { template } = input;
  if (kind === 'ip' && ioc.includes(':')) {
    template = platform === 'aql'
      // QRadar keeps IPv6 addresses in fields of their own.
      ? template.replace(/\b(source|destination)ip\b/g, '$1v6')
      // Only IPv4 has a mapped form.
      : template.replaceAll(', "::ffff:{{ioc}}"', '');
  }
  const values: Record<string, string> = {
    ioc: escapeSiemValue(platform, ioc),
    host: escapeSiemValue(platform, hostOf(kind, ioc)),
    hashField: hashField(ioc),
    days: String(normalizeSiemDays(input.days)),
    date: localDate(now),
    uuid,
  };
  return fill(template, values);
}

/** One pass: a placeholder inside the IoC itself is not filled in. */
function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (whole, name: string) =>
    Object.hasOwn(values, name) ? values[name]! : whole,
  );
}

export interface SiemBulkInput {
  platform: SiemPlatform;
  kind: SiemKind;
  iocs: readonly string[];
  days?: number;
  now?: Date;
  uuid?: string;
}

const HASH_FIELDS = ['MD5', 'SHA1', 'SHA256'] as const;

/** One query for many indicators of one kind. Always built in: a user's template holds one indicator. */
export function renderSiemBulkQuery(input: SiemBulkInput): string {
  const { platform, kind, now = new Date(), uuid = crypto.randomUUID() } = input;
  const raw = input.iocs.map((ioc) => (kind === 'file' ? ioc.toLowerCase() : kind === 'ip' ? canonicalIp(ioc) : ioc));
  // Page text in an indicator must not be read as a placeholder.
  const escape = (value: string) => escapeSiemValue(platform, value);
  const marks: string[] = [];
  const hold = (value: string) => `\u0000${marks.push(escape(value)) - 1}\u0000`;
  const unique = [...new Set(raw)];
  // Addresses are plain tokens, and the builders look at their form.
  const iocs = unique.map(kind === 'ip' ? escape : hold);
  const query = buildSiemQuery(platform, kind, {
    iocs,
    hosts: [...new Set(unique.map((ioc) => hostOf(kind, ioc)))].map(hold),
    hashes: HASH_FIELDS
      .map((field) => ({ field, values: iocs.filter((_, i) => hashField(unique[i]!) === field) }))
      .filter(({ values }) => values.length),
    subject: 'reported indicators',
  });
  return fill(query, { days: String(normalizeSiemDays(input.days)), date: localDate(now), uuid })
    .replace(/\u0000(\d+)\u0000/g, (_, index: string) => marks[Number(index)]!);
}
