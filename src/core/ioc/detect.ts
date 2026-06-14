// Kullanıcı girdisini IoC türüne (IP, domain, URL, hash) ayırır; özel/rezerve IP'leri dış taramaya kapatır.

export type IocKind = 'ip' | 'domain' | 'url' | 'file' | 'unknown';
export type HashType = 'md5' | 'sha1' | 'sha256';

export interface DetectedIoc {
  kind: IocKind;
  value: string;
  reason?: string;
  hashType?: HashType;
}

function stripIpv6Brackets(s: string): string {
  if (s.startsWith('[') && s.endsWith(']')) {
    return s.slice(1, -1);
  }
  return s;
}

// Metnin geçerli bir IPv6 adresi olup olmadığını kontrol eder (:: sıkıştırma ve IPv4 tail dahil).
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

function parseIpv4Octets(ip: unknown): number[] | null {
  const parts = String(ip ?? '').trim().split('.');
  if (parts.length !== 4) {
    return null;
  }
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const n = Number(parts[i]);
    if (!Number.isInteger(n) || n < 0 || n > 255) {
      return null;
    }
    out.push(n);
  }
  return out;
}

function normalizeIpv6ForCheck(raw: unknown): string {
  let s = String(raw ?? '').trim().toLowerCase();
  if (s.startsWith('[') && s.endsWith(']')) {
    s = s.slice(1, -1);
  }
  const pct = s.indexOf('%');
  if (pct !== -1) {
    s = s.slice(0, pct);
  }
  return s;
}

// ::ffff: önekli IPv6 adresinden gömülü IPv4'ü çıkarır.
function ipv4FromMappedIpv6(raw: unknown): string | null {
  const s = normalizeIpv6ForCheck(raw);
  const dotted = s.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i);
  if (dotted) {
    return dotted[1] ?? null;
  }
  const hexPair = s.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (hexPair) {
    const hi = parseInt(hexPair[1] ?? '', 16);
    const lo = parseInt(hexPair[2] ?? '', 16);
    if (!Number.isFinite(hi) || !Number.isFinite(lo)) {
      return null;
    }
    return [(hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255].join('.');
  }
  return null;
}

// IPv4'ün internete yönlendirilebilir (public) bir adres olup olmadığını kontrol eder.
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

// IPv6'nın internete yönlendirilebilir (public) bir adres olup olmadığını kontrol eder.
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
  if (/^fe[89ab][0-9a-f]{0,2}$/i.test(head)) {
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

// IP özel veya rezerve aralıktaysa taramayı durdurmak için hata fırlatır.
export function assertPublicRoutableIp(ip: unknown): void {
  if (!isPublicRoutableIp(ip)) {
    throw new PrivateIpError(ip);
  }
}

// IPv4/IPv6'nın VT veya AbuseIPDB gibi dış servislere gönderilebilir olup olmadığını döner.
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

// Ham metni URL, IP, dosya hash'i veya domain olarak sınıflandırır.
export function detectIoc(raw: unknown): DetectedIoc {
  const s = String(raw ?? '').trim();
  if (!s) {
    return { kind: 'unknown', value: s, reason: 'empty' };
  }

  if (/^https?:\/\//i.test(s)) {
    try {
      new URL(s);
      return { kind: 'url', value: s };
    } catch {
      return { kind: 'unknown', value: s, reason: 'invalid-url' };
    }
  }

  const ipv4Re =
    /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
  if (ipv4Re.test(s)) {
    return { kind: 'ip', value: s };
  }

  if (isIpv6(s)) {
    return { kind: 'ip', value: stripIpv6Brackets(s).toLowerCase() };
  }

  if (/^[a-fA-F0-9]{32}$/.test(s)) {
    return { kind: 'file', value: s.toLowerCase(), hashType: 'md5' };
  }
  if (/^[a-fA-F0-9]{40}$/.test(s)) {
    return { kind: 'file', value: s.toLowerCase(), hashType: 'sha1' };
  }
  if (/^[a-fA-F0-9]{64}$/.test(s)) {
    return { kind: 'file', value: s.toLowerCase(), hashType: 'sha256' };
  }

  const domainRe =
    /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/;
  if (domainRe.test(s) && !/\s/.test(s) && s.length <= 253) {
    return { kind: 'domain', value: s.toLowerCase() };
  }

  return { kind: 'unknown', value: s, reason: 'no-match' };
}
