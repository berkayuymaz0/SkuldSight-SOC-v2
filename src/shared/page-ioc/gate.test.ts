import { describe, expect, it } from 'vitest';

import {
  normalizeContentIocListMode,
  pageMatchesRules,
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
