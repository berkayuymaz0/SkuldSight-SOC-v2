// RSS/Atom XML parse ve bağlantı normalizasyonu.

import { NEWS_SUMMARY_MAX_CHARS, type FeedItem } from '@/core/schemas/feeds';

import { feedSourceNameFromUrl } from '@/shared/news-sources';

import {
  decodeEntities,
  stripHtmlToPlainText,
  truncatePlainSummary,
  xmlContentToHtml,
} from './html-text';

export { NEWS_SUMMARY_MAX_CHARS };

export const NEWS_MAX_ITEMS_PER_FEED = 8;
/**
 * Strip öncesi ham etiket içeriği üst sınırı (content:encoded vb.). Kaçışlı HTML
 * (`&lt;p&gt;`) ve uzun `<img srcset>` işaretlemesi ilk 2000 karakteri yiyebildiği için
 * metne yer kalsın diye 8000; işlem doğrusal.
 */
export const NEWS_SUMMARY_RAW_MAX_CHARS = 8000;

/**
 * Başlık gibi düz metin alanları: önce gerçek etiketler sökülür, sonra entity'ler
 * çözülür — `&lt;script&gt;` yazılmış bir başlık "<script>" metni olarak kalır
 * (UI textContent kullanır). Çift kodlama (`&amp;rsquo;`) decodeEntities ile çözülür.
 */
function xmlTextContent(raw: unknown): string {
  if (raw == null) {
    return '';
  }
  const unwrapped = String(raw).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  return decodeEntities(unwrapped.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

/** Sondaki `<!-- ... -->` yorumlarını ve boşlukları regex geri izlemesi olmadan atar. */
function stripTrailingComments(text: string): string {
  let end = text.trimEnd().length;
  for (;;) {
    const body = text.slice(0, end);
    if (!body.endsWith('-->')) return body;
    const open = body.lastIndexOf('<!--');
    if (open < 0) return body;
    end = body.slice(0, open).trimEnd().length;
  }
}

/** Baştaki XML bildirimi, yorum ve DOCTYPE'ları doğrusal olarak atlar. */
function skipProlog(text: string): string {
  let pos = 0;
  for (;;) {
    while (pos < text.length && /\s/.test(text[pos]!)) pos++;
    let close = -1;
    if (text.startsWith('<?', pos)) close = text.indexOf('?>', pos + 2) + 2;
    else if (text.startsWith('<!--', pos)) close = text.indexOf('-->', pos + 4) + 3;
    else if (text.slice(pos, pos + 9).toUpperCase() === '<!DOCTYPE') close = text.indexOf('>', pos + 9) + 1;
    if (close <= 0) return text.slice(pos);
    pos = close;
  }
}

/**
 * True when the body is an RSS/Atom/RDF document (not an HTML challenge page).
 * Trailing HTML comments are allowed (W3 Total Cache footers, etc.).
 * Doğrusal zaman: önceki `(?:\s*<!--…-->)+\s*$` regex'i uzun boşluk kuyruğunda
 * kuadratikti (200 000 boşlukta ~27 sn SW kilidi).
 */
export function isCatalogFeedDocument(text: string): boolean {
  const document = skipProlog(String(text || ''));
  const root = /^<(rss|feed|rdf:RDF)\b[^>]*>/i.exec(document);
  if (!root) {
    return false;
  }
  if (root[0].endsWith('/>')) {
    return true;
  }
  const tag = root[1]!;
  const tail = stripTrailingComments(document).slice(-(tag.length + 32));
  return new RegExp(`</${tag}\\s*>$`, 'i').test(tail);
}

/** `<tag>` … `</tag>` bloklarını indexOf ile, kapanmayan bloğu tekrar taramadan dolaşır. */
function* iterateBlocks(xml: string, tag: string): Generator<string> {
  const lower = xml.toLowerCase();
  const open = `<${tag}`;
  const close = `</${tag}>`;
  let pos = 0;
  for (;;) {
    let start = lower.indexOf(open, pos);
    // `<itemFoo>` / `<items>` gibi önek eşleşmelerini atla.
    while (start >= 0 && /[\w:-]/.test(lower[start + open.length] ?? '')) {
      start = lower.indexOf(open, start + open.length);
    }
    if (start < 0) return;
    const end = lower.indexOf(close, start + open.length);
    if (end < 0) return; // kapanış yok → sonraki açılışlar da kapanmaz
    yield xml.slice(start, end + close.length);
    pos = end + close.length;
  }
}

// Blok içinden belirtilen etiketin ham iç içeriğini döndürür.
function extractTagInner(block: string, tagName: string): string | null {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)</${tagName}\\s*>`, 'i');
  const m = re.exec(String(block || ''));
  return m ? (m[1] ?? '') : null;
}

// RSS item bloğundan belirtilen etiketin düz metnini ayıklar.
function extractRssTag(block: string, tagName: string): string {
  const inner = extractTagInner(block, tagName);
  return inner == null ? '' : xmlTextContent(inner);
}

/** Ham etiket içeriğini HTML katmanına çevirip strip öncesi kısaltır. */
function extractRssTagHtml(block: string, tagName: string): string {
  const inner = extractTagInner(block, tagName);
  if (!inner) {
    return '';
  }
  return xmlContentToHtml(inner.slice(0, NEWS_SUMMARY_RAW_MAX_CHARS));
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? decodeEntities(m[1] ?? m[2] ?? '').trim() : null;
}

/**
 * Atom entry'den makale bağlantısı: `rel="alternate"` (veya RFC 4287'ye göre
 * rel'siz link) tercih edilir; self/edit/enclosure/replies asla seçilmez.
 */
function extractAtomLink(block: string): string {
  let fallback = '';
  for (const m of String(block || '').matchAll(/<link\b[^>]*>/gi)) {
    const href = attr(m[0], 'href');
    if (!href) continue;
    const rel = (attr(m[0], 'rel') ?? 'alternate').toLowerCase();
    if (rel === 'alternate') {
      const type = (attr(m[0], 'type') ?? '').toLowerCase();
      if (!type || type.includes('html')) return href;
      fallback ||= href;
    } else if (rel === 'related' || rel === 'via') {
      fallback ||= href;
    }
  }
  return fallback;
}

/** RSS/Atom blokundan özet metnini ayıklar, HTML'i temizler ve kısaltır. */
function extractItemSummary(block: string, isAtom: boolean): string {
  const html = isAtom
    ? extractRssTagHtml(block, 'summary') || extractRssTagHtml(block, 'content')
    : extractRssTagHtml(block, 'description') || extractRssTagHtml(block, 'content:encoded');
  return truncatePlainSummary(stripHtmlToPlainText(html), NEWS_SUMMARY_MAX_CHARS);
}

// RSS item'dan kalıcı makale bağlantısını (link veya guid) çözümler.
function rssItemPermalink(block: string, baseUrl: string): string {
  const link = normalizeFeedLink(extractRssTag(block, 'link'), baseUrl);
  if (link) {
    return link;
  }
  const linkTag = /<link\b[^>]*\bhref\s*=[^>]*>/i.exec(block);
  const href = linkTag ? attr(linkTag[0], 'href') : null;
  if (href) {
    const resolved = normalizeFeedLink(href, baseUrl);
    if (resolved) return resolved;
  }
  const guid = extractRssTag(block, 'guid');
  if (guid && /^https?:\/\//i.test(guid)) {
    return normalizeFeedLink(guid);
  }
  return '';
}

/**
 * Feed bağlantısını yalnızca http/https şemalarına izin vererek normalize eder.
 * `baseUrl` verilirse göreli bağlantılar (`/2024/post`) feed adresine göre çözülür.
 */
export function normalizeFeedLink(rawLink: string, baseUrl?: string): string {
  const href = String(rawLink || '').trim();
  if (!href) {
    return '';
  }
  try {
    const parsed = baseUrl ? new URL(href, baseUrl) : new URL(href);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href.slice(0, 1000);
    }
  } catch {
    // ignore invalid URLs
  }
  return '';
}

function pushParsedItem(
  items: FeedItem[],
  source: string,
  title: string,
  link: string,
  pubDate: string,
  summary: string,
  maxItems: number,
): boolean {
  if (!title || !link || items.length >= maxItems) {
    return items.length >= maxItems;
  }
  items.push({
    title: title.slice(0, 300),
    link,
    pubDate: pubDate.slice(0, 120),
    source,
    ...(summary ? { summary } : {}),
  });
  return items.length >= maxItems;
}

// RSS veya Atom XML'ini FeedItem listesine dönüştürür (erken çıkışlı incremental scan).
export function parseFeedItems(
  xmlText: string,
  feedUrl: string,
  maxItems = NEWS_MAX_ITEMS_PER_FEED,
): FeedItem[] {
  const xml = String(xmlText || '');
  const source = feedSourceNameFromUrl(feedUrl);
  const items: FeedItem[] = [];

  let sawItem = false;
  for (const block of iterateBlocks(xml, 'item')) {
    sawItem = true;
    const title = extractRssTag(block, 'title');
    const link = rssItemPermalink(block, feedUrl);
    const pubDate = extractRssTag(block, 'pubDate') || extractRssTag(block, 'dc:date');
    const summary = extractItemSummary(block, false);
    if (pushParsedItem(items, source, title, link, pubDate, summary, maxItems)) {
      return items;
    }
  }
  if (sawItem) {
    return items;
  }

  for (const block of iterateBlocks(xml, 'entry')) {
    const title = extractRssTag(block, 'title');
    const link = normalizeFeedLink(extractAtomLink(block), feedUrl);
    const pubDate = extractRssTag(block, 'published') || extractRssTag(block, 'updated');
    const summary = extractItemSummary(block, true);
    if (pushParsedItem(items, source, title, link, pubDate, summary, maxItems)) {
      return items;
    }
  }
  return items;
}
