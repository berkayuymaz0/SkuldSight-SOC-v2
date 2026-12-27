// IPv4/IPv6 CIDR matching for locally held block lists (Chrome-free).

import { canonicalIp, isIpToken } from './validate/ip';

export interface IpNumber {
  bits: 32 | 128;
  value: bigint;
}

export interface CidrRange {
  bits: 32 | 128;
  /** Network address shifted down to its prefix. */
  prefix: bigint;
  shift: bigint;
}

function ipv4Number(ip: string): bigint {
  return ip.split('.').reduce((acc, part) => (acc << 8n) | BigInt(Number(part)), 0n);
}

/** Numeric form of an address; an IPv4-mapped IPv6 address counts as IPv4. */
export function parseIpNumber(raw: string): IpNumber | null {
  if (!isIpToken(raw)) return null;
  const ip = canonicalIp(raw);
  if (!ip.includes(':')) return { bits: 32, value: ipv4Number(ip) };
  const [head = '', tail] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const gap = 8 - left.length - right.length;
  if (tail === undefined ? gap !== 0 : gap < 1) return null;
  const groups = [...left, ...Array<string>(gap).fill('0'), ...right];
  if (!groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) return null;
  const value = groups.reduce((acc, group) => (acc << 16n) | BigInt(`0x${group}`), 0n);
  return value >> 32n === 0xffffn ? { bits: 32, value: value & 0xffffffffn } : { bits: 128, value };
}

export function parseCidr(raw: string): CidrRange | null {
  const match = /^([0-9a-f.:]+)\/(\d{1,3})$/i.exec(raw.trim());
  if (!match) return null;
  const ip = parseIpNumber(match[1]!);
  const length = Number(match[2]);
  if (!ip || length > ip.bits) return null;
  const shift = BigInt(ip.bits - length);
  return { bits: ip.bits, prefix: ip.value >> shift, shift };
}

export function cidrContains(range: CidrRange, ip: IpNumber): boolean {
  return range.bits === ip.bits && ip.value >> range.shift === range.prefix;
}
