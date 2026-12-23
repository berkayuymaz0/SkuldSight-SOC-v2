// PSL tabanlı domain doğrulama birim testleri.

import { describe, expect, it } from 'vitest';
import { isDomainToken, isRegistrableDomain } from './domain';

describe('isRegistrableDomain', () => {
  it('accepts valid registrable domains', () => {
    expect(isRegistrableDomain('example.com')).toBe(true);
    expect(isRegistrableDomain('EXAMPLE.COM')).toBe(true);
    expect(isRegistrableDomain('sub.example.co.uk')).toBe(true);
    expect(isRegistrableDomain('user.github.io')).toBe(true);
  });

  it('accepts hosting providers listed as private suffixes, but not bare ICANN suffixes', () => {
    for (const host of ['duckdns.org', 'ngrok.io', 'github.io', 's3.amazonaws.com']) {
      expect(isRegistrableDomain(host)).toBe(true);
    }
    for (const suffix of ['com', 'co.uk']) expect(isRegistrableDomain(suffix)).toBe(false);
  });

  it('rejects file-extension false positives', () => {
    expect(isRegistrableDomain('readme.txt')).toBe(false);
    expect(isRegistrableDomain('report.pdf')).toBe(false);
    expect(isRegistrableDomain('config.json')).toBe(false);
  });

  it('rejects localhost and IP-like hostnames', () => {
    expect(isRegistrableDomain('localhost')).toBe(false);
    expect(isRegistrableDomain('192.168.1.1')).toBe(false);
    expect(isRegistrableDomain('')).toBe(false);
    expect(isRegistrableDomain('   ')).toBe(false);
  });
});

describe('isDomainToken', () => {
  it('accepts IDN domains (punycode TLD and Unicode input)', () => {
    expect(isDomainToken('xn--e1afmkfd.xn--p1ai')).toBe(true);
    expect(isDomainToken('пример.рф')).toBe(true);
    expect(isDomainToken('örnek.com.tr')).toBe(true);
  });

  it('accepts valid domain tokens', () => {
    expect(isDomainToken('example.com')).toBe(true);
    expect(isDomainToken('sub.example.co.uk')).toBe(true);
    expect(isDomainToken('user.github.io')).toBe(true);
  });

  it('rejects file-extension and email-like tokens', () => {
    expect(isDomainToken('readme.txt')).toBe(false);
    expect(isDomainToken('report.pdf')).toBe(false);
    expect(isDomainToken('berkay.uymaz@gmail.com')).toBe(false);
  });
});
