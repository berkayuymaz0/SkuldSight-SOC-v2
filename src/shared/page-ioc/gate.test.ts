import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  normalizeContentIocListMode,
  isUsablePageRule,
  pageMatchesRules,
  splitPageRules,
  parsePageListRules,
  serializePageListRules,
  shouldBlockOnPageIoc,
} from './gate';

describe('parsePageListRules', () => {
  it('splits lines, trims, lowercases, and drops comments', () => {
    expect(
      parsePageListRules('Example.COM\n# comment\n  *.internal.local  \n\n'),
    ).toEqual(['example.com', '*.internal.local']);
  });
});

describe('serializePageListRules', () => {
  it('joins normalized rules', () => {
    expect(serializePageListRules(['Evil.IO', ' *.x.com '])).toBe('evil.io\n*.x.com');
  });
});

describe('pageMatchesRules', () => {
  const loc = {
    href: 'https://app.evil.io/path/x',
    host: 'app.evil.io',
    path: '/path/x',
  };

  it('matches exact host and suffix host', () => {
    expect(pageMatchesRules(loc, ['evil.io'])).toBe(true);
    expect(pageMatchesRules(loc, ['app.evil.io'])).toBe(true);
    expect(pageMatchesRules(loc, ['other.io'])).toBe(false);
  });

  it('matches wildcard suffix', () => {
    expect(pageMatchesRules(loc, ['*.evil.io'])).toBe(true);
    expect(pageMatchesRules(loc, ['*.io'])).toBe(true);
  });

  it('matches url and path prefixes', () => {
    expect(pageMatchesRules(loc, ['https://app.evil.io/'])).toBe(true);
    expect(pageMatchesRules(loc, ['https://app.evil.io'])).toBe(true);
    expect(pageMatchesRules(loc, ['/path'])).toBe(true);
    expect(pageMatchesRules(loc, ['/other'])).toBe(false);
  });

  it('rejects URL-prefix host spoof (boundary required after rule)', () => {
    const spoof = {
      href: 'https://soc.example.com.evil.com/alerts',
      host: 'soc.example.com.evil.com',
      path: '/alerts',
    };
    expect(pageMatchesRules(spoof, ['https://soc.example.com'])).toBe(false);
    expect(
      pageMatchesRules(
        { href: 'https://soc.example.com/alerts', host: 'soc.example.com', path: '/alerts' },
        ['https://soc.example.com'],
      ),
    ).toBe(true);
  });
});

describe('shouldBlockOnPageIoc', () => {
  const location = {
    href: 'https://soc.example.com/alerts',
    host: 'soc.example.com',
    path: '/alerts',
  };

  it('blacklist: empty allows; match blocks', () => {
    expect(
      shouldBlockOnPageIoc({
        mode: 'blacklist',
        blacklistRules: [],
        whitelistRules: [],
        location,
      }),
    ).toBe(false);
    expect(
      shouldBlockOnPageIoc({
        mode: 'blacklist',
        blacklistRules: ['soc.example.com'],
        whitelistRules: [],
        location,
      }),
    ).toBe(true);
  });

  it('whitelist: empty blocks; match allows; miss blocks', () => {
    expect(
      shouldBlockOnPageIoc({
        mode: 'whitelist',
        blacklistRules: [],
        whitelistRules: [],
        location,
      }),
    ).toBe(true);
    expect(
      shouldBlockOnPageIoc({
        mode: 'whitelist',
        blacklistRules: [],
        whitelistRules: ['soc.example.com'],
        location,
      }),
    ).toBe(false);
    expect(
      shouldBlockOnPageIoc({
        mode: 'whitelist',
        blacklistRules: [],
        whitelistRules: ['other.com'],
        location,
      }),
    ).toBe(true);
  });
});

describe('normalizeContentIocListMode', () => {
  it('defaults to blacklist', () => {
    expect(normalizeContentIocListMode(undefined)).toBe('blacklist');
    expect(normalizeContentIocListMode('whitelist')).toBe('whitelist');
    expect(normalizeContentIocListMode('nope')).toBe('blacklist');
  });
});

describe('pageMatchesRules — rule spellings', () => {
  const at = (href: string) => {
    const url = new URL(href);
    return { href, host: url.hostname, path: url.pathname };
  };

  it.each([
    ['a.com/', 'https://a.com/'],
    ['*.a.com/', 'https://x.a.com/'],
    ['a.com/path', 'https://a.com/path/sub'],
    ['a.com:8443', 'https://a.com:8443/'],
    ['a.com:443', 'https://a.com/'],
    ['https://a.com:443/', 'https://a.com/x'],
    ['https://*.a.com', 'https://x.a.com/'],
    ['münchen.de', 'https://münchen.de/'],
    ['https://a.com/x?q=1', 'https://a.com/x?q=1#top'],
  ])('%s covers %s', (rule, href) => {
    expect(pageMatchesRules(at(href), [rule])).toBe(true);
  });

  it.each([
    ['a.com/path', 'https://a.com/pathology'],
    ['a.com/path', 'https://a.com/other'],
    ['a.com:8443', 'https://a.com/'],
    ['a.com', 'https://nota.com/'],
    ['https://a.com', 'http://a.com/'],
    ['https://a.com', 'https://x.a.com/'],
    ['not a rule', 'https://a.com/'],
  ])('%s does not cover %s', (rule, href) => {
    expect(pageMatchesRules(at(href), [rule])).toBe(false);
  });
});

describe('rule usability', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('does not depend on how the browser reads "*" in a host', () => {
    // Chrome percent-encodes it; Node keeps it.
    const Native = URL;
    vi.stubGlobal('URL', class extends Native {
      override get hostname(): string {
        return super.hostname.replaceAll('*', '%2a');
      }
    });
    expect(isUsablePageRule('mail.*.com')).toBe(false);
  });

  const page = (href: string) => {
    const url = new URL(href);
    return { href, host: url.hostname, path: url.pathname };
  };

  it.each(['mail.*.com', 'a.*', '10.0.0.*', '10.0.0.0/8', 'not a rule', 'a.com, b.com', '/a/*/b', 'https://'])(
    'refuses %s',
    (rule) => expect(isUsablePageRule(rule)).toBe(false),
  );

  it.each([
    ['a.com', 'https://a.com/x'],
    ['*.a.com', 'https://b.a.com/'],
    ['a.com/*', 'https://a.com/x'],
    ['https://a.com/docs/*', 'https://a.com/docs/1'],
    ['*://a.com/*', 'https://a.com/x'],
    ['*://*.a.com/*', 'https://b.a.com/x'],
    ['/admin/*', 'https://a.com/admin/x'],
    ['a.com:8443', 'https://a.com:8443/'],
    ['*', 'https://a.com/'],
  ])('accepts %s and matches %s', (rule, href) => {
    expect(isUsablePageRule(rule)).toBe(true);
    expect(pageMatchesRules(page(href), [rule])).toBe(true);
  });

  it('keeps the limits of a rule that ends in /*', () => {
    expect(pageMatchesRules(page('https://a.com/docs2'), ['a.com/docs/*'])).toBe(false);
    expect(pageMatchesRules(page('https://b.a.com/'), ['*://a.com/*'])).toBe(false);
  });

  it('splits pasted lists but not a sentence', () => {
    expect(splitPageRules('a.com\r\n# note\nb.com, *.c.com d.com;e.com')).toEqual(['a.com', 'b.com', '*.c.com', 'd.com', 'e.com']);
    expect(splitPageRules('https://a.com/x,y')).toEqual(['https://a.com/x,y']);
    expect(splitPageRules('not a rule')).toEqual(['not a rule']);
  });
});
