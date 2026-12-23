// Haber özetleri için HTML/entity temizleme (RSS + USOM ortak).

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  sbquo: '‚',
  bdquo: '„',
  laquo: '«',
  raquo: '»',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  bull: '•',
  middot: '·',
  reg: '®',
  copy: '©',
  trade: '™',
  deg: '°',
  times: '×',
  euro: '€',
  pound: '£',
  shy: '',
  zwj: '',
  zwnj: '',
};

const ENTITY_RE = /&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z][a-z0-9]{1,31}));?/gi;

/** Kod noktasını metne çevirir; NUL, kontrol karakteri, surrogate ve aralık dışını atar. */
function codePointToText(cp: number): string {
  if (!Number.isInteger(cp) || cp <= 0 || cp > 0x10ffff) return '';
  if (cp >= 0xd800 && cp <= 0xdfff) return '';
  // CR/LF/TAB metin içinde boşluk olarak kalır; diğer C0/C1 kontrol karakterleri düşer.
  if (cp === 0x09 || cp === 0x0a || cp === 0x0d) return ' ';
  if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return '';
  return String.fromCodePoint(cp);
}

/**
 * Tek geçişte HTML/XML entity çözer. Sayısal referanslarda `;` opsiyonel
 * (HTML ayrıştırıcılarıyla aynı — SANS ISC `I&#x27m` yazıyor); bilinmeyen
 * isimli entity'ler olduğu gibi kalır.
 */
export function decodeEntitiesOnce(text: string): string {
  return text.replace(ENTITY_RE, (match, dec: string | undefined, hex: string | undefined, name: string | undefined) => {
    if (dec !== undefined) return codePointToText(Number(dec));
    if (hex !== undefined) return codePointToText(Number.parseInt(hex, 16));
    if (!match.endsWith(';')) return match;
    return NAMED_ENTITIES[name!.toLowerCase()] ?? match;
  });
}

/** Çift/üçlü kodlanmış metni (CrowdStrike `&amp;rsquo;`) en fazla üç geçişte çözer. */
export function decodeEntities(text: string): string {
  let value = text;
  for (let pass = 0; pass < 3; pass++) {
    const next = decodeEntitiesOnce(value);
    if (next === value) break;
    value = next;
  }
  return value;
}

/**
 * XML eleman içeriğini içerdiği HTML/metin katmanına çevirir: CDATA bölümleri
 * literal kalır, dışındaki XML entity'leri bir kez çözülür. Böylece hem
 * `<![CDATA[<p>..</p>]]>` hem de kaçışlı `&lt;p&gt;..` açıklamaları aynı HTML'e iner.
 */
export function xmlContentToHtml(raw: string): string {
  const text = String(raw || '');
  let out = '';
  let pos = 0;
  while (pos < text.length) {
    const open = text.indexOf('<![CDATA[', pos);
    if (open < 0) {
      out += decodeEntitiesOnce(text.slice(pos));
      break;
    }
    out += decodeEntitiesOnce(text.slice(pos, open));
    const close = text.indexOf(']]>', open + 9);
    if (close < 0) {
      out += text.slice(open + 9);
      break;
    }
    out += text.slice(open + 9, close);
    pos = close + 3;
  }
  return out;
}

/** Ham HTML gövdesini düz metne çevirir (özet için): etiketler → boşluk, sonra entity. */
export function stripHtmlToPlainText(raw: string): string {
  const html = String(raw || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    // Sınırda kesilmiş (kapanmamış) son etiket özete sızmasın.
    .replace(/<[a-z/!][^>]*$/i, ' ');
  return decodeEntities(html)
    .replace(/\s+/g, ' ')
    .trim();
}

/** Düz metni kart özeti uzunluğuna kısaltır (surrogate çiftini bölmeden). */
export function truncatePlainSummary(text: string, maxChars: number): string {
  const trimmed = String(text || '').trim();
  if (!trimmed) {
    return '';
  }
  if (trimmed.length <= maxChars) {
    return trimmed;
  }
  let cut = trimmed.slice(0, maxChars - 1);
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}
