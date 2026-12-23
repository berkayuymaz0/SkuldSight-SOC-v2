// IoC sınıflandırma ve public IP kontrolü birim testleri.

import { describe, expect, it } from 'vitest';
import { detectIoc, isPublicRoutableIp } from './detect';

describe('detectIoc', () => {
  it('returns IDN domains in punycode form', () => {
    expect(detectIoc('пример.рф')).toEqual({ kind: 'domain', value: 'xn--e1afmkfd.xn--p1ai' });
  });

  it.each([
    '$(printf test)', '`printf test`', 'example.com; printf test',
    '8.8.8.8 && printf test', 'powershell -EncodedCommand AAAA',
    '<script>alert(1)</script>', 'javascript:alert(1)',
  ])('rejects command/HTML input as an IOC: %s', input => {
    expect(detectIoc(input).kind).toBe('unknown');
  });

  it('returns unknown for empty input', () => {
    expect(detectIoc('')).toEqual({ kind: 'unknown', value: '', reason: 'empty' });
    expect(detectIoc('   ')).toEqual({ kind: 'unknown', value: '', reason: 'empty' });
    expect(detectIoc(null)).toEqual({ kind: 'unknown', value: '', reason: 'empty' });
  });

  it('detects valid HTTP and HTTPS URLs', () => {
    expect(detectIoc('https://example.com')).toEqual({
      kind: 'url',
      value: 'https://example.com',
    });
    expect(detectIoc('http://example.com/path?q=1')).toEqual({
      kind: 'url',
      value: 'http://example.com/path?q=1',
    });
    expect(detectIoc('HTTPS://EXAMPLE.COM')).toEqual({
      kind: 'url',
      value: 'HTTPS://EXAMPLE.COM',
    });
    expect(detectIoc('https://alice:s3cret@evil.com/login')).toEqual({
      kind: 'url',
      value: 'https://evil.com/login',
    });
  });

  it('returns invalid-url for malformed URL prefixes', () => {
    expect(detectIoc('http://')).toEqual({
      kind: 'unknown',
      value: 'http://',
      reason: 'invalid-url',
    });
    expect(detectIoc('https://')).toEqual({
      kind: 'unknown',
      value: 'https://',
      reason: 'invalid-url',
    });
  });

  it('detects IPv4 addresses', () => {
    expect(detectIoc('8.8.8.8')).toEqual({ kind: 'ip', value: '8.8.8.8' });
    expect(detectIoc('192.168.1.1')).toEqual({ kind: 'ip', value: '192.168.1.1' });
    expect(detectIoc('0.0.0.0')).toEqual({ kind: 'ip', value: '0.0.0.0' });
  });

  it('rejects invalid IPv4-looking strings', () => {
    expect(detectIoc('999.999.999.999')).toEqual({
      kind: 'unknown',
      value: '999.999.999.999',
      reason: 'no-match',
    });
    expect(detectIoc('1.2.3')).toEqual({
      kind: 'unknown',
      value: '1.2.3',
      reason: 'no-match',
    });
  });

  it('detects IPv6 addresses', () => {
    expect(detectIoc('::1')).toEqual({ kind: 'ip', value: '::1' });
    expect(detectIoc('[::1]')).toEqual({ kind: 'ip', value: '::1' });
    expect(detectIoc('2001:db8::1')).toEqual({ kind: 'ip', value: '2001:db8::1' });
    expect(detectIoc('fe80::1%eth0')).toEqual({ kind: 'ip', value: 'fe80::1%eth0' });
  });

  it('detects file hashes', () => {
    const md5 = 'd41d8cd98f00b204e9800998ecf8427e';
    const sha1 = 'a'.repeat(40);
    const sha256 = 'b'.repeat(64);

    expect(detectIoc(md5)).toEqual({
      kind: 'file',
      value: md5,
      hashType: 'md5',
    });
    expect(detectIoc(sha1.toUpperCase())).toEqual({
      kind: 'file',
      value: sha1.toLowerCase(),
      hashType: 'sha1',
    });
    expect(detectIoc(sha256)).toEqual({
      kind: 'file',
      value: sha256,
      hashType: 'sha256',
    });
  });

  it('detects domains', () => {
    expect(detectIoc('example.com')).toEqual({
      kind: 'domain',
      value: 'example.com',
    });
    expect(detectIoc('EXAMPLE.COM')).toEqual({
      kind: 'domain',
      value: 'example.com',
    });
    expect(detectIoc('sub.example.co.uk')).toEqual({
      kind: 'domain',
      value: 'sub.example.co.uk',
    });
    expect(detectIoc('user.github.io')).toEqual({
      kind: 'domain',
      value: 'user.github.io',
    });
  });

  it('rejects file-extension and email false positives (extract parity)', () => {
    expect(detectIoc('readme.txt')).toEqual({
      kind: 'unknown',
      value: 'readme.txt',
      reason: 'no-match',
    });
    expect(detectIoc('report.pdf')).toEqual({
      kind: 'unknown',
      value: 'report.pdf',
      reason: 'no-match',
    });
    expect(detectIoc('berkay.uymaz@gmail.com')).toEqual({
      kind: 'unknown',
      value: 'berkay.uymaz@gmail.com',
      reason: 'no-match',
    });
  });

  it('returns unknown for unmatched input', () => {
    expect(detectIoc('not an ioc')).toEqual({
      kind: 'unknown',
      value: 'not an ioc',
      reason: 'no-match',
    });
    expect(detectIoc('example')).toEqual({
      kind: 'unknown',
      value: 'example',
      reason: 'no-match',
    });
    expect(detectIoc('example .com')).toEqual({
      kind: 'unknown',
      value: 'example .com',
      reason: 'no-match',
    });
  });
});

describe('isPublicRoutableIp', () => {
  it.each([
    '0:0:0:0:0:0:0:1', '0:0:0:0:0:0:0:0',
    '0:0:0:0:0:ffff:127.0.0.1', '0:0:0:0:0:ffff:0a00:0001',
    '2001:0db8::1', '0064:ff9b::a00:1', '2001:4860::1%eth0',
  ])('rejects non-public IPv6 spelling %s', ip => {
    expect(isPublicRoutableIp(ip)).toBe(false);
  });

  it.each(['0:0:0:0:0:ffff:8.8.8.8', '2001:4860:4860:0000:0000:0000:0000:8888'])(
    'preserves public IPv6 spelling %s', ip => expect(isPublicRoutableIp(ip)).toBe(true),
  );

  it('returns false for empty input', () => {
    expect(isPublicRoutableIp('')).toBe(false);
    expect(isPublicRoutableIp('   ')).toBe(false);
    expect(isPublicRoutableIp(null)).toBe(false);
  });

  it('allows public IPv4 addresses', () => {
    expect(isPublicRoutableIp('8.8.8.8')).toBe(true);
    expect(isPublicRoutableIp('1.1.1.1')).toBe(true);
  });

  it('blocks private and reserved IPv4 ranges', () => {
    expect(isPublicRoutableIp('10.0.0.1')).toBe(false);
    expect(isPublicRoutableIp('127.0.0.1')).toBe(false);
    expect(isPublicRoutableIp('192.168.1.1')).toBe(false);
    expect(isPublicRoutableIp('172.16.0.1')).toBe(false);
    expect(isPublicRoutableIp('169.254.1.1')).toBe(false);
    expect(isPublicRoutableIp('100.64.0.1')).toBe(false);
    expect(isPublicRoutableIp('0.0.0.0')).toBe(false);
    expect(isPublicRoutableIp('224.0.0.1')).toBe(false);
    expect(isPublicRoutableIp('192.0.0.1')).toBe(false);
    expect(isPublicRoutableIp('198.18.0.1')).toBe(false);
    expect(isPublicRoutableIp('198.51.100.1')).toBe(false);
    expect(isPublicRoutableIp('203.0.113.1')).toBe(false);
  });

  it('blocks loopback and ULA IPv6 addresses', () => {
    expect(isPublicRoutableIp('::1')).toBe(false);
    expect(isPublicRoutableIp('::')).toBe(false);
    expect(isPublicRoutableIp('fe80::1')).toBe(false);
    expect(isPublicRoutableIp('fec0::1')).toBe(false);
    expect(isPublicRoutableIp('feff::1')).toBe(false);
    expect(isPublicRoutableIp('fc00::1')).toBe(false);
    expect(isPublicRoutableIp('ff00::1')).toBe(false);
    expect(isPublicRoutableIp('2001:db8::1')).toBe(false);
  });

  it('allows public IPv6 addresses', () => {
    expect(isPublicRoutableIp('2001:4860:4860::8888')).toBe(true);
    expect(isPublicRoutableIp('2606:4700:4700::1111')).toBe(true);
  });

  it('evaluates IPv4-mapped IPv6 via IPv4 rules', () => {
    expect(isPublicRoutableIp('::ffff:192.168.1.1')).toBe(false);
    expect(isPublicRoutableIp('::ffff:8.8.8.8')).toBe(true);
    expect(isPublicRoutableIp('::ffff:0a00:0001')).toBe(false);
  });

  it('evaluates deprecated IPv4-compatible IPv6 via IPv4 rules', () => {
    expect(isPublicRoutableIp('::127.0.0.1')).toBe(false);
    expect(isPublicRoutableIp('::10.0.0.1')).toBe(false);
    expect(isPublicRoutableIp('::192.168.1.1')).toBe(false);
    expect(isPublicRoutableIp('::7f00:1')).toBe(false);
    expect(isPublicRoutableIp('::a00:1')).toBe(false);
    expect(isPublicRoutableIp('::8.8.8.8')).toBe(true);
  });

  it('rejects non-decimal IPv4 octet forms Number() would coerce', () => {
    expect(isPublicRoutableIp('0x10.0.0.1')).toBe(false);
    expect(isPublicRoutableIp('1e2.0.0.1')).toBe(false);
    expect(isPublicRoutableIp('+1.2.3.4')).toBe(false);
    expect(isPublicRoutableIp('08.0.0.1')).toBe(false);
  });
});

describe('octal/hex IPv4 URL hosts', () => {
  it('rejects misleading octal/hex hosts that URL parsers decimalize', () => {
    // 010.0.0.1 → 8.0.0.1 (public) but literal looks like RFC1918 10.x
    expect(detectIoc('http://010.0.0.1/')).toEqual({
      kind: 'unknown',
      value: 'http://010.0.0.1/',
      reason: 'invalid-url',
    });
    expect(detectIoc('https://0177.0.0.1/')).toEqual({
      kind: 'unknown',
      value: 'https://0177.0.0.1/',
      reason: 'invalid-url',
    });
    expect(detectIoc('http://0x7f.0.0.1/')).toEqual({
      kind: 'unknown',
      value: 'http://0x7f.0.0.1/',
      reason: 'invalid-url',
    });
  });

  it('still accepts strict dotted-decimal public URL hosts', () => {
    expect(detectIoc('http://8.8.8.8/')).toEqual({ kind: 'url', value: 'http://8.8.8.8/' });
    expect(detectIoc('http://1.1.1.1/path')).toEqual({ kind: 'url', value: 'http://1.1.1.1/path' });
  });
});
