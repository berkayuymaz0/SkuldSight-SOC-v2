// collectIocRanges golden testleri — email FP, dosya uzantısı, PSL doğrulama.

import { describe, expect, it } from 'vitest';
import type { ContentIocKind, IocRange } from './types';
import { collectIocRanges } from './collect-ranges';

function rangesOfKind(ranges: IocRange[], kind: ContentIocKind): string[] {
  return ranges.filter((r) => r.kind === kind).map((r) => r.value);
}

describe('collectIocRanges', () => {
  it('returns empty array for empty input', () => {
    expect(collectIocRanges('')).toEqual([]);
  });

  it('filters private/loopback URL hosts', () => {
    expect(rangesOfKind(collectIocRanges('see http://192.168.1.1/admin'), 'url')).toEqual([]);
    expect(rangesOfKind(collectIocRanges('see http://127.0.0.1/'), 'url')).toEqual([]);
    expect(rangesOfKind(collectIocRanges('see http://localhost/x'), 'url')).toEqual([]);
  });

  it('strips URL userinfo credentials and still extracts the URL (no email occupy FN)', () => {
    const ranges = collectIocRanges('see https://alice:s3cret@evil.com/login now');
    expect(rangesOfKind(ranges, 'url')).toEqual(['https://evil.com/login']);
    expect(ranges.filter((r) => (r as { kind: string }).kind === 'email')).toEqual([]);
  });

  it('rejects single-label and .local URL hosts', () => {
    expect(rangesOfKind(collectIocRanges('see http://intranet/dash'), 'url')).toEqual([]);
    expect(rangesOfKind(collectIocRanges('see https://app.corp.local/x'), 'url')).toEqual([]);
  });

  it.each([
    ['visit example.com today', ['example.com']],
    ['berkay.uymaz@gmail.com', []],
    ['user.name@example.com', []],
    ['admin@sub.example.com', []],
    ['readme.txt', []],
    ['report.pdf', []],
    ['sub.example.co.uk', ['sub.example.co.uk']],
  ] as const)('domain extraction: %s', (input, expectedDomains) => {
    expect(rangesOfKind(collectIocRanges(input), 'domain')).toEqual(expectedDomains);
  });

  it('extracts URL without separate domain badge for hostname', () => {
    const ranges = collectIocRanges('https://evil.com/x');
    expect(rangesOfKind(ranges, 'url')).toEqual(['https://evil.com/x']);
    expect(rangesOfKind(ranges, 'domain')).toEqual([]);
  });

  it('accepts private suffix domains', () => {
    expect(rangesOfKind(collectIocRanges('user.github.io'), 'domain')).toEqual([
      'user.github.io',
    ]);
  });

  it('keeps standalone domain when email and domain coexist', () => {
    const ranges = collectIocRanges('contact@evil.com and evil.com');
    expect(rangesOfKind(ranges, 'domain')).toEqual(['evil.com']);
  });

  it('extracts public IP addresses', () => {
    expect(rangesOfKind(collectIocRanges('connect to 8.8.8.8 now'), 'ip')).toEqual([
      '8.8.8.8',
    ]);
  });

  it.each([
    ['connect to 192.168.1.1 now'],
    ['loopback at 127.0.0.1 today'],
    ['private net 10.0.0.1 gateway'],
    ['link-local 169.254.1.1 seen'],
    // Version-like IPv4 shape (e.g. app version string) — still a private/reserved octet,
    // so it must not be surfaced as a scannable IP badge.
    ['upgraded to v10.0.0.1 release'],
  ] as const)('golden: filters private/reserved IPv4 %s', (input) => {
    expect(rangesOfKind(collectIocRanges(input), 'ip')).toEqual([]);
  });

  it('extracts file hashes', () => {
    const md5 = 'd41d8cd98f00b204e9800998ecf8427e';
    expect(rangesOfKind(collectIocRanges(`hash ${md5} found`), 'file')).toEqual([md5]);
  });

  it('extracts defanged hxxps URL', () => {
    const ranges = collectIocRanges('see hxxps://evil.com/path for details');
    expect(rangesOfKind(ranges, 'url')).toEqual(['https://evil.com/path']);
    expect(rangesOfKind(ranges, 'domain')).toEqual([]);
  });

  it('extracts defanged domain with bracket dots', () => {
    expect(rangesOfKind(collectIocRanges('visit evil[.]com today'), 'domain')).toEqual([
      'evil.com',
    ]);
  });
});
