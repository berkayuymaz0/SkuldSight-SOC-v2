import { describe, expect, it } from 'vitest';
import { cidrContains, parseCidr, parseIpNumber } from './cidr';

const inside = (cidr: string, ip: string) => cidrContains(parseCidr(cidr)!, parseIpNumber(ip)!);

describe('CIDR matching', () => {
  it.each([
    ['1.10.16.0/20', '1.10.15.255', false],
    ['1.10.16.0/20', '1.10.16.0', true],
    ['1.10.16.0/20', '1.10.31.255', true],
    ['1.10.16.0/20', '1.10.32.0', false],
    ['203.0.113.7/32', '203.0.113.7', true],
    ['203.0.113.7/32', '203.0.113.8', false],
    ['0.0.0.0/0', '255.255.255.255', true],
    ['223.0.0.0/8', '223.255.255.255', true],
    ['2001:db8::/32', '2001:db8:ffff:ffff:ffff:ffff:ffff:ffff', true],
    ['2001:db8::/32', '2001:db9::', false],
    ['2001:db8:0:8000::/49', '2001:db8:0:8000::1', true],
    ['2001:db8:0:8000::/49', '2001:db8:0:7fff::1', false],
    ['1.10.16.0/20', '::ffff:1.10.16.5', true],
    ['1.10.16.0/20', '2001:db8::1', false],
  ])('%s contains %s: %s', (cidr, ip, expected) => {
    expect(inside(cidr, ip)).toBe(expected);
  });

  it.each(['1.2.3.0', '1.2.3.0/33', '1.2.3/24', '2001:db8::/129', 'x/8', '', '1.2.3.0/-1'])('rejects %s', (cidr) => {
    expect(parseCidr(cidr)).toBeNull();
  });
});
