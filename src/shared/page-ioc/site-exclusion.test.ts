import { describe, expect, it } from 'vitest';

import { isSiteExcluded, siteRuleFor, withSiteExcluded } from './site-exclusion';

describe('site exclusion', () => {
  it('takes the host from an https address only', () => {
    expect(siteRuleFor('https://Wiki.Corp.example/a?b')).toBe('wiki.corp.example');
    expect(siteRuleFor('chrome://extensions')).toBe('');
    expect(siteRuleFor('')).toBe('');
  });

  it('adds one rule, keeps the others, and takes only its own away', () => {
    const added = withSiteExcluded('mail.example\n/admin', 'wiki.example', true);
    expect(added).toBe('mail.example\n/admin\nwiki.example');
    expect(isSiteExcluded(added, 'wiki.example')).toBe(true);
    expect(withSiteExcluded(added, 'wiki.example', true)).toBe(added);
    expect(withSiteExcluded(added, 'wiki.example', false)).toBe('mail.example\n/admin');
  });

  it('leaves a wider rule to the settings', () => {
    expect(withSiteExcluded('*.corp.example', 'wiki.corp.example', false)).toBeNull();
  });
});
