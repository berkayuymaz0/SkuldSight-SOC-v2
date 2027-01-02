// "Do not mark this site": one rule in the blacklist, added and removed as a whole host.

import { pageMatchesRules, parsePageListRules, serializePageListRules } from './gate';

/** The rule for a page address, or '' for one that cannot be listed. */
export function siteRuleFor(url: string): string {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' ? hostname.toLowerCase() : '';
  } catch {
    return '';
  }
}

export function isSiteExcluded(rawList: unknown, host: string): boolean {
  return pageMatchesRules({ href: `https://${host}/`, host, path: '/' }, parsePageListRules(rawList));
}

/** Null when a wider rule keeps the site excluded: that one is changed in the settings. */
export function withSiteExcluded(rawList: unknown, host: string, excluded: boolean): string | null {
  const rules = parsePageListRules(rawList);
  if (excluded) {
    return isSiteExcluded(rawList, host) ? String(rawList ?? '') : serializePageListRules([...rules, host]);
  }
  const next = serializePageListRules(rules.filter((rule) => rule !== host));
  return isSiteExcluded(next, host) ? null : next;
}
