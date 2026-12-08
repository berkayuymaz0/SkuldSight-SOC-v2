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

/** True when location matches any list rule (domain, *.wild, URL prefix, /path). */
export function pageMatchesRules(
  parts: PageLocationParts,
  rules: readonly string[],
): boolean {
  if (!rules.length) {
    return false;
  }
  const href = String(parts.href || '').toLowerCase();
  const host = String(parts.host || '').toLowerCase();
  const path = String(parts.path || '').toLowerCase();
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i]!;
    if (rule === '*') {
      return true;
    }
    if (rule.indexOf('://') >= 0) {
      if (href.indexOf(rule) === 0) {
        const next = href.charAt(rule.length);
        // Require a URL boundary after the rule so
        // https://soc.example.com does not match https://soc.example.com.evil.com/...
        if (rule.endsWith('/') || !next || next === '/' || next === '?' || next === '#') {
          return true;
        }
      }
      continue;
    }
    if (rule[0] === '/') {
      if (path.indexOf(rule) === 0) {
        return true;
      }
      continue;
    }
    if (rule.indexOf('*.') === 0) {
      const suffix = rule.slice(2);
      if (host === suffix || host.endsWith('.' + suffix)) {
        return true;
      }
      continue;
    }
    if (host === rule || host.endsWith('.' + rule)) {
      return true;
    }
  }
  return false;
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
