// VT parse katmanında kullanılan boyut, tarih, DNS ve URL biçimlendirme yardımcıları.

// Bayt değerini okunabilir B/KB/MB/GB/TB string'ine çevirir.
export function formatBytes(n: unknown): string {
  const num = Number(n);
  if (!Number.isFinite(num) || num < 0) {
    return '';
  }
  if (num < 1024) {
    return `${num} B`;
  }
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = num;
  let i = -1;
  do {
    v /= 1024;
    i++;
  } while (v >= 1024 && i < units.length - 1);
  const rounded =
    v >= 10 || Math.abs(Math.round(v) - v) < 0.05 ? Math.round(v) : Number(v.toFixed(1));
  return `${rounded} ${units[i]}`;
}

// VT Unix zaman damgasını UTC ISO metnine dönüştürür.
export function formatVtUnix(ts: unknown): string {
  if (ts == null || ts === '') {
    return '';
  }
  const num = Number(ts);
  if (!Number.isFinite(num)) {
    return '';
  }
  try {
    const d = new Date(num * 1000);
    return `${d.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
  } catch {
    return '';
  }
}

// Metni boşlukları sıkıştırarak belirtilen uzunlukta keser.
export function truncateStr(val: unknown, max?: number): string {
  const s = String(val ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  const n = Number(max) > 0 ? Number(max) : 120;
  if (!s) {
    return '';
  }
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

// Dizi elemanlarını ayraçla birleştirir; üst sınır kadar eleman alır.
export function joinLimited(arr: unknown, sep?: string, max?: number): string {
  if (!Array.isArray(arr)) {
    return '';
  }
  const lim = Number(max) > 0 ? Number(max) : 5;
  return arr
    .filter((x) => x != null && String(x).trim())
    .slice(0, lim)
    .map((x) => String(x).trim())
    .join(sep || ', ');
}

// VT tags dizisini virgülle ayrılmış kısa metne dönüştürür.
export function formatTagsList(tags: unknown, max?: number): string {
  if (!Array.isArray(tags)) {
    return '';
  }
  return joinLimited(tags, ', ', max || 6);
}

// Ham whois metninde ilk "Alan: değer" satırını bulur.
function whoisField(text: string, name: string): string {
  const m = new RegExp(`^[ \\t]*${name}:[ \\t]*(\\S.*)$`, 'im').exec(text);
  return m ? truncateStr(m[1], 80) : '';
}

// Whois'ten registrar ve tarih özetini üretir. VT v3 whois'i düz metin döndürür.
export function formatWhoisSummary(whois: unknown): string {
  if (typeof whois === 'string') {
    const day = (name: string) => whoisField(whois, name).replace(/T\d{2}:.*$/, '');
    const created = day('Creation Date');
    const updated = day('Updated Date');
    return [
      whoisField(whois, 'Registrar'),
      created && `created ${created}`,
      updated && `updated ${updated}`,
    ].filter(Boolean).join(' · ');
  }
  if (!whois || typeof whois !== 'object') {
    return '';
  }
  const w = whois as Record<string, unknown>;
  const bits: string[] = [];
  if (w.registrar) {
    bits.push(String(w.registrar));
  }
  if (w.creation_date != null && w.creation_date !== '') {
    bits.push(`created ${formatVtUnix(w.creation_date)}`);
  }
  if (w.updated_date != null && w.updated_date !== '') {
    bits.push(`updated ${formatVtUnix(w.updated_date)}`);
  }
  return bits.join(' · ');
}

// DNS kayıtlarından A/AAAA/CNAME değerlerini noktalı virgülle listeler.
export function formatDnsRecordValues(records: unknown, max?: number): string {
  if (!Array.isArray(records)) {
    return '';
  }
  const lim = Number(max) > 0 ? Number(max) : 5;
  const out: string[] = [];
  for (let i = 0; i < records.length && out.length < lim; i++) {
    const r = records[i] as Record<string, unknown> | null;
    if (!r) {
      continue;
    }
    const t = String(r.type || '').toUpperCase();
    const val = r.value != null ? String(r.value).trim() : '';
    if (!val || (t !== 'A' && t !== 'AAAA' && t !== 'CNAME')) {
      continue;
    }
    out.push(`${t} ${val}`);
  }
  return out.join('; ');
}

// HTTPS sertifika objesinden CN, issuer ve thumbprint özeti üretir.
export function formatHttpsCertSummary(cert: unknown): string {
  if (!cert || typeof cert !== 'object') {
    return '';
  }
  const c = cert as {
    subject?: { CN?: string };
    issuer?: { O?: string };
    thumbprint_sha256?: string;
  };
  const parts: string[] = [];
  if (c.subject?.CN) {
    parts.push(`CN ${c.subject.CN}`);
  }
  if (c.issuer?.O) {
    parts.push(`issuer ${c.issuer.O}`);
  }
  if (c.thumbprint_sha256) {
    parts.push(`sha256 ${String(c.thumbprint_sha256).slice(0, 16)}…`);
  }
  return parts.join(' · ');
}

// URL yönlendirme zincirini ok ok işaretiyle birleştirir.
export function formatRedirectChain(chain: unknown, max?: number): string {
  if (!Array.isArray(chain)) {
    return '';
  }
  const lim = Number(max) > 0 ? Number(max) : 4;
  const hops: string[] = [];
  for (let i = 0; i < chain.length && hops.length < lim; i++) {
    const hop = chain[i] as { url?: string; target?: string } | string | null;
    const u =
      hop != null && typeof hop === 'object'
        ? String(hop.url || hop.target || '').trim()
        : hop != null
          ? String(hop).trim()
          : '';
    if (u) {
      hops.push(truncateStr(u, 80));
    }
  }
  return hops.join(' → ');
}

// URL string'ini VT v3 url id formatına (base64url) dönüştürür.
export function urlToVtId(urlStr: string): string {
  try {
    const bytes = new TextEncoder().encode(String(urlStr || ''));
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]!);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    return '';
  }
}

// VT categories objesini anahtar: değer çiftlerinden oluşan metne dönüştürür.
export function stringifyCategories(cats: unknown): string {
  if (!cats || typeof cats !== 'object') {
    return '';
  }
  return Object.keys(cats as Record<string, unknown>)
    .map((k) => `${k}: ${(cats as Record<string, unknown>)[k]}`)
    .join('; ');
}
