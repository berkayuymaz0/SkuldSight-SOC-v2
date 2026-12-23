// Pure page-list matching and on-page IoC gate (unit-testable, no DOM).

export type ContentIocListMode = 'blacklist' | 'whitelist';

export interface PageLocationParts {
  href: string;
  host: string;
  path: string;
}

/** Parse newline-separated list rules (# comments skipped). */
export function parsePageListRules(raw: unknown): string[] {
  return String(raw ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim().toLowerCase())
    .filter((line) => !!line && line.indexOf('#') !== 0);
}

/** Join rules back to storage string (one per line). */
export function serializePageListRules(rules: readonly string[]): string {
  return rules.map((r) => String(r || '').trim().toLowerCase()).filter(Boolean).join('\n');
}

interface ParsedRule {
  /** `*` — every page. */
  any?: boolean;
  /** Lowercased path (and query) prefix; empty = whole site. */
  path: string;
  /** Punycode host; undefined = any host (`/path` rules). */
  host?: string;
  subdomains?: boolean;
  /** Set for rules written with a scheme, e.g. `https:`. */
  protocol?: string;
  /** Effective port, only when the rule pins one. */
  port?: string;
}

const DEFAULT_PORTS: Record<string, string> = { 'http:': '80', 'https:': '443' };
const RULE_RE = /^(?:([a-z][a-z0-9+.-]*|\*):\/\/)?(\*\.)?(.*)$/;
/** `10.0.0.0/8` reads as a host with the path `/8`; network ranges are not supported. */
const CIDR_RE = /^\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}$/;

function toUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

/** Host, port and path are read by URL(), so ports, IDN and a trailing "/" just work. */
function parseRule(raw: string): ParsedRule | null {
  // "Everything below" is what a path rule already means: `a.com/docs/*` = `a.com/docs`.
  const rule = raw.length > 2 && raw.endsWith('/*') ? raw.slice(0, raw[0] === '/' ? -1 : -2) : raw;
  if (rule === '*') {
    return { any: true, path: '' };
  }
  if (rule[0] === '/') {
    return { path: rule };
  }
  const match = RULE_RE.exec(rule);
  const rest = match?.[3] ?? '';
  const hasScheme = !!match?.[1];
  const scheme = match?.[1] === '*' ? undefined : match?.[1];
  const url = rest ? toUrl(`${scheme ?? 'http'}://${rest}`) : null;
  if (!url) {
    return null;
  }
  const path = `${url.pathname}${url.search}${url.hash}`.toLowerCase();
  const explicitPort = /^[^/?#]*:(\d+)(?=[/?#]|$)/.exec(rest)?.[1];
  return {
    host: url.hostname,
    // A bare domain covers its subdomains; a full URL names one host unless "*." is used.
    subdomains: !hasScheme || !!match?.[2],
    protocol: scheme ? `${scheme}:` : undefined,
    port: scheme ? url.port || DEFAULT_PORTS[url.protocol] : explicitPort,
    path: path === '/' ? '' : path,
  };
}

/** False for a rule that can never match a page, e.g. `mail.*.com` or `10.0.0.*`. */
export function isUsablePageRule(raw: string): boolean {
  const rule = raw.trim().toLowerCase();
  if (CIDR_RE.test(rule)) {
    return false;
  }
  if (rule === '*') {
    return true;
  }
  // Read from the text itself: Chrome's URL() turns "*" in a host into "%2a" and accepts it.
  const rest = (RULE_RE.exec(rule)?.[3] ?? '').replace(/\/\*$/, '/');
  return !/[\s*]/.test(rest) && !/^[^/]*,/.test(rest) && !!parseRule(rule);
}

/** Splits pasted or typed text into rules: lines always, spaces and commas only between rule-like parts. */
export function splitPageRules(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && line[0] !== '#')
    .flatMap((line) => {
      const parts = line.split(/[\s;]+|,\s+|,(?=[^/]*$)/).map((part) => part.replace(/,$/, '')).filter(Boolean);
      return parts.every((part) => /[.*:/]/.test(part)) ? parts : [line];
    });
}

const parsedRules = new Map<string, ParsedRule | null>();

function cachedRule(rule: string): ParsedRule | null {
  let parsed = parsedRules.get(rule);
  if (parsed === undefined) {
    if (parsedRules.size >= 500) {
      parsedRules.clear();
    }
    parsed = parseRule(rule);
    parsedRules.set(rule, parsed);
  }
  return parsed;
}

/** Prefix match that stops at a URL boundary: `/docs` covers `/docs/a`, not `/docs2`. */
function hasPathPrefix(path: string, prefix: string): boolean {
  if (!path.startsWith(prefix)) {
    return false;
  }
  const next = path.charAt(prefix.length);
  return prefix.endsWith('/') || !next || next === '/' || next === '?' || next === '#';
}

/** True when location matches any list rule (domain[:port][/path], *.wild, URL prefix, /path). */
export function pageMatchesRules(
  parts: PageLocationParts,
  rules: readonly string[],
): boolean {
  if (!rules.length) {
    return false;
  }
  const url = toUrl(String(parts.href || ''));
  const host = String(parts.host || '').toLowerCase();
  const path = String(parts.path || '').toLowerCase();
  const full = url ? `${url.pathname}${url.search}${url.hash}`.toLowerCase() : path;
  const port = url ? url.port || DEFAULT_PORTS[url.protocol] : undefined;
  return rules.some((raw) => {
    const rule = cachedRule(raw);
    if (!rule) {
      return false;
    }
    if (rule.any) {
      return true;
    }
    if (rule.host === undefined) {
      return path.startsWith(rule.path);
    }
    if (host !== rule.host && !(rule.subdomains && host.endsWith(`.${rule.host}`))) {
      return false;
    }
    if (rule.protocol && rule.protocol !== url?.protocol) {
      return false;
    }
    if (rule.port && rule.port !== port) {
      return false;
    }
    return !rule.path || hasPathPrefix(full, rule.path);
  });
}

/**
 * Whether on-page IoC highlighting must be blocked for this page.
 * Feature-off is handled by callers via contentIocBadgesEnabled.
 *
 * - blacklist: block when a rule matches; empty list → allow everywhere
 * - whitelist: allow only when a rule matches; empty list → block everywhere
 */
export function shouldBlockOnPageIoc(opts: {
  mode: ContentIocListMode;
  blacklistRules: readonly string[];
  whitelistRules: readonly string[];
  location: PageLocationParts;
}): boolean {
  const mode = opts.mode === 'whitelist' ? 'whitelist' : 'blacklist';
  if (mode === 'whitelist') {
    if (!opts.whitelistRules.length) {
      return true;
    }
    return !pageMatchesRules(opts.location, opts.whitelistRules);
  }
  if (!opts.blacklistRules.length) {
    return false;
  }
  return pageMatchesRules(opts.location, opts.blacklistRules);
}

export function normalizeContentIocListMode(raw: unknown): ContentIocListMode {
  return raw === 'whitelist' ? 'whitelist' : 'blacklist';
}
