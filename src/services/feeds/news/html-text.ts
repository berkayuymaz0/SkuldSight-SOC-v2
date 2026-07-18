// Haber özetleri için HTML/entity temizleme (RSS + USOM ortak).

/** Ham HTML/XML gövdesini düz metne çevirir (özet için). */
export function stripHtmlToPlainText(raw: string): string {
  return String(raw || '')
    .replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#8217;/g, "'")
    .replace(/&#8216;/g, "'")
    .replace(/&#8220;/g, '"')
    .replace(/&#8221;/g, '"')
    .replace(/&#8230;/g, '...')
    .replace(/&#(\d+);/g, (_, n: string) => {
      const num = Number(n);
      return Number.isFinite(num) ? String.fromCharCode(num) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** Düz metni kart özeti uzunluğuna kısaltır. */
export function truncatePlainSummary(text: string, maxChars: number): string {
  const trimmed = String(text || '').trim();
  if (!trimmed) {
    return '';
  }
  if (trimmed.length <= maxChars) {
    return trimmed;
  }
  return `${trimmed.slice(0, maxChars - 1).trimEnd()}…`;
}
