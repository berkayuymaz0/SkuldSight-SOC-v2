// IP doğrulama — classify ve extract için paylaşılan kurallar.

function stripIpv6Brackets(s: string): string {
  if (s.startsWith('[') && s.endsWith(']')) {
    return s.slice(1, -1);
  }
  return s;
}

/** Metnin geçerli bir IPv6 adresi olup olmadığını kontrol eder (:: sıkıştırma ve IPv4 tail dahil). */
export function isIpv6(raw: unknown): boolean {
  let s = String(raw ?? '').trim();
  if (s.startsWith('[') && s.endsWith(']')) {
    s = s.slice(1, -1);
  }
  const pct = s.indexOf('%');
  if (pct !== -1) {
    s = s.slice(0, pct);
  }
  if (!s || s.indexOf(':') === -1) {
    return false;
  }
  const halves = s.split('::');
  if (halves.length > 2) {
    return false;
  }
  const compressed = halves.length === 2;
  const ipv4Re =
    /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
  function countGroups(seg: string): number {
    if (seg === '') {
      return 0;
    }
    const g = seg.split(':');
    let n = 0;
    for (let i = 0; i < g.length; i++) {
      const piece = g[i] ?? '';
      if (/^[0-9a-fA-F]{1,4}$/.test(piece)) {
        n += 1;
      } else if (i === g.length - 1 && ipv4Re.test(piece)) {
        n += 2;
      } else {
        return -1;
      }
    }
    return n;
  }
  const head = countGroups(halves[0] ?? '');
  if (head < 0) {
    return false;
  }
  if (!compressed) {
    return head === 8;
  }
  const tail = countGroups(halves[1] ?? '');
  if (tail < 0) {
    return false;
  }
  return head + tail <= 7;
}

/** Strict dotted-decimal only — reject hex/exponent/sign forms Number() would accept (`0x10`, `1e2`, `+1`). */
function parseIpv4Octets(ip: unknown): number[] | null {
  const parts = String(ip ?? '').trim().split('.');
  if (parts.length !== 4) {
    return null;
  }
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const part = parts[i] ?? '';
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) {
      return null;
    }
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) {
      return null;
    }
    out.push(n);
  }
  return out;
}

/** Comparable IP spelling: expanded, zero-padded or bracketed IPv6 becomes the compressed form. */
export function canonicalIp(value: string): string {
  const s = String(value || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!s.includes(':')) return s;
  try {
    return new URL(`http://[${s}]/`).hostname.slice(1, -1);
  } catch {
    return s;
  }
}

function normalizeIpv6ForCheck(raw: unknown): string {
  let s = String(raw ?? '').trim().toLowerCase();
  if (s.startsWith('[') && s.endsWith(']')) {
    s = s.slice(1, -1);
  }
  // Canonicalize expanded/zero-padded forms before prefix and mapped-IPv4 checks.
  // Scoped addresses are local to an interface and must never leave the device.
  if (s.includes('%')) return '';
  try {
    return new URL(`http://[${s}]/`).hostname.slice(1, -1);
  } catch {
    return '';
  }
}

function ipv4FromHexPair(hiHex: string, loHex: string): string | null {
  const hi = parseInt(hiHex, 16);
  const lo = parseInt(loHex, 16);
  if (!Number.isFinite(hi) || !Number.isFinite(lo)) {
    return null;
  }
  return [(hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255].join('.');
}

/** IPv4-mapped (`::ffff:a.b.c.d`) and deprecated IPv4-compatible (`::a.b.c.d`) → dotted IPv4. */
function ipv4FromMappedIpv6(raw: unknown): string | null {
  const s = normalizeIpv6ForCheck(raw);
  if (!s) {
    return null;
  }
  const mappedDotted = s.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i);
  if (mappedDotted) {
    return mappedDotted[1] ?? null;
  }
  const mappedHex = s.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (mappedHex) {
    return ipv4FromHexPair(mappedHex[1] ?? '', mappedHex[2] ?? '');
  }
  // IPv4-compatible (RFC 4291 deprecated): ::a.b.c.d or ::HHHH:LLLL (only last 32 bits set).
  const compatDotted = s.match(/^::(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (compatDotted) {
    return compatDotted[1] ?? null;
  }
  const compatHex = s.match(/^::([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (compatHex) {
    return ipv4FromHexPair(compatHex[1] ?? '', compatHex[2] ?? '');
  }
  return null;
}

function isPublicRoutableIpv4(ip: unknown): boolean {
  const o = parseIpv4Octets(ip);
  if (!o) {
    return false;
  }
  const a = o[0] ?? 0;
  const b = o[1] ?? 0;
  const c = o[2] ?? 0;
  if (a === 0 || a === 10 || a === 127) {
    return false;
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return false;
  }
  if (a === 169 && b === 254) {
    return false;
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return false;
  }
  if (a === 192 && b === 168) {
    return false;
  }
  if (a >= 224) {
    return false;
  }
  if (a === 192 && b === 0 && (c === 0 || c === 2)) {
    return false;
  }
  if (a === 192 && b === 88 && c === 99) {
    return false;
  }
  if (a === 198 && (b === 18 || b === 19)) {
    return false;
  }
  if (a === 198 && b === 51 && c === 100) {
    return false;
  }
  if (a === 203 && b === 0 && c === 113) {
    return false;
  }
  return true;
}

function isPublicRoutableIpv6(ip: unknown): boolean {
  const s = normalizeIpv6ForCheck(ip);
  if (!s || !isIpv6(s)) {
    return false;
  }
  if (s === '::1' || s === '::') {
    return false;
  }
  const parts = s.split(':');
  const head = parts[0] ?? '';
  // fe80::/10 link-local + deprecated fec0::/10 site-local (fe80–feff).
  if (/^fe[89a-f][0-9a-f]{0,2}$/i.test(head)) {
    return false;
  }
  if (/^f[cd][0-9a-f]{0,2}$/i.test(head)) {
    return false;
  }
  if (/^ff[0-9a-f]{0,2}$/i.test(head)) {
    return false;
  }
  if (head === '2001' && (parts[1] === '0' || parts[1] === '0000' || parts[1] === '')) {
    return false;
  }
  if (head === '2002') {
    return false;
  }
  if (head === '64' && parts[1] === 'ff9b') {
    return false;
  }
  if (s === '2001:db8' || s.indexOf('2001:db8:') === 0) {
    return false;
  }
  return true;
}

export class PrivateIpError extends Error {
  readonly errorKey = 'errorPrivateIp';
  readonly errorVars: Record<string, string>;

  constructor(ip: unknown) {
    super('Private or reserved IP addresses cannot be sent to external lookup services.');
    this.name = 'PrivateIpError';
    this.errorVars = { ip: String(ip ?? '') };
  }
}

/** IP özel veya rezerve aralıktaysa taramayı durdurmak için hata fırlatır. */
export function assertPublicRoutableIp(ip: unknown): void {
  if (!isPublicRoutableIp(ip)) {
    throw new PrivateIpError(ip);
  }
}

/** IPv4/IPv6'nın VT veya AbuseIPDB gibi dış servislere gönderilebilir olup olmadığını döner. */
export function isPublicRoutableIp(ip: unknown): boolean {
  const s = String(ip ?? '').trim();
  if (!s) {
    return false;
  }
  if (s.indexOf(':') !== -1) {
    const mapped = ipv4FromMappedIpv6(s);
    if (mapped) {
      return isPublicRoutableIpv4(mapped);
    }
    return isPublicRoutableIpv6(s);
  }
  return isPublicRoutableIpv4(s);
}

const IPV4_TOKEN_RE =
  /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;

/** Tam satır IPv4 veya IPv6 token'ı olup olmadığını doğrular. */
export function isIpToken(raw: unknown): { value: string } | null {
  const s = String(raw ?? '').trim();
  if (!s) {
    return null;
  }
  if (IPV4_TOKEN_RE.test(s)) {
    return { value: s };
  }
  if (isIpv6(s)) {
    return { value: stripIpv6Brackets(s).toLowerCase() };
  }
  return null;
}
