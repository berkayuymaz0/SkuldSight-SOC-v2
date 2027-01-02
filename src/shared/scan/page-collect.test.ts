import { describe, expect, it } from 'vitest';

import { isCommonOrOwnDomain } from './common-domains';
import {
  MAX_COLLECT_IOCS_TOTAL,
  mergeCollectedFrames,
  pageCollectMessageSchema,
  type PageCollectDone,
} from './page-collect';

const frame = (iocs: PageCollectDone['iocs'], pageHost = '', truncated = false): PageCollectDone => ({
  type: 'done', pageHost, truncated, iocs,
});

describe('mergeCollectedFrames', () => {
  it('puts the top document first, adds counts and marks common domains', () => {
    const page = mergeCollectedFrames([
      frame([{ kind: 'ip', value: '185.220.101.4', count: 1 }, { kind: 'domain', value: 'nested.evil.com', count: 1 }]),
      frame([
        { kind: 'domain', value: 'blog.vendor.com', count: 1 },
        { kind: 'ip', value: '185.220.101.4', count: 2 },
        { kind: 'domain', value: 'docs.google.com', count: 1 },
      ], 'www.vendor.com'),
    ]);
    expect(page.items.map(({ value, count, common }) => [value, count, common])).toEqual([
      ['blog.vendor.com', 1, true],
      ['185.220.101.4', 3, false],
      ['docs.google.com', 1, true],
      ['nested.evil.com', 1, false],
    ]);
  });

  it('caps the joined list and keeps the truncated flag of any frame', () => {
    const many = (prefix: string) => Array.from({ length: 500 }, (_, i) => (
      { kind: 'domain' as const, value: `${prefix}${i}.evil.com`, count: 1 }));
    const page = mergeCollectedFrames([frame(many('a')), frame(many('b')), frame(many('c'))]);
    expect(page.items).toHaveLength(MAX_COLLECT_IOCS_TOTAL);
    expect(page.truncated).toBe(true);
    expect(mergeCollectedFrames([frame([], '', true)]).truncated).toBe(true);
  });
});

describe('isCommonOrOwnDomain', () => {
  it.each([
    ['domain', 'login.microsoft.com', true],
    ['url', 'https://www.google.com/search?q=x', true],
    ['url', 'https://docs.google.com/forms/x', false],
    ['url', 'https://raw.githubusercontent.com/evil/repo/main/payload.exe', false],
    ['url', 'https://evil-bucket.s3.amazonaws.com/', false],
    ['domain', 'd1234.cloudfront.net', false],
    ['domain', 'raw.githubusercontent.com', true],
    ['url', 'https://www.github.com/', true],
    ['domain', 'github.com', true],
    ['domain', 'microsoft.com.evil.io', false],
    ['domain', 'evilgoogle.com', false],
    ['ip', '8.8.8.8', false],
    ['url', 'not a url', false],
  ])('%s %s → %s', (kind, value, expected) => {
    expect(isCommonOrOwnDomain(kind, value)).toBe(expected);
  });
});

it('refuses malformed frame answers', () => {
  for (const value of [null, {}, { type: 'done' }, { type: 'done', pageHost: '', truncated: false,
    iocs: [{ kind: 'script', value: 'x', count: 1 }] }, { type: 'done', pageHost: '', truncated: false,
    iocs: [{ kind: 'url', value: 'x'.repeat(5000), count: 1 }] }]) {
    expect(pageCollectMessageSchema.safeParse(value).success).toBe(false);
  }
});
