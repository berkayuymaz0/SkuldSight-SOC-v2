// CVE numarası tanıma. Chrome'dan bağımsız; şema ve arayüz aynı kuralı kullanır.

const CVE = String.raw`CVE-(?:19|20)\d{2}-\d{4,7}`;
const CVE_ONLY = new RegExp(`^${CVE}$`);
const CVE_IN_TEXT = new RegExp(String.raw`(?<![\w-])${CVE}(?![\w]|-\w)`, 'gi');
/** Hyphen look-alikes that word processors and vendor pages put into CVE numbers. */
const DASHES = /[\u2010-\u2015\u2212]/g;

export function isCve(value: unknown): value is string {
  return typeof value === 'string' && CVE_ONLY.test(value);
}

export interface CveRange {
  start: number;
  end: number;
  value: string;
}

/** Every CVE number in the text and where it stands. */
export function findCveRanges(text: string): CveRange[] {
  // One character for one, so the offsets fit the original text.
  return [...String(text || '').replace(DASHES, '-').matchAll(CVE_IN_TEXT)]
    .map((match) => ({ start: match.index, end: match.index + match[0].length, value: match[0].toUpperCase() }));
}

/** Cheap first question: could the text hold a CVE number? */
export const mayContainCve = (text: string): boolean => /cve/i.test(text);

/** Distinct CVE numbers in the text, upper case, in order of appearance. */
export function findCves(text: string): string[] {
  return [...new Set(findCveRanges(text).map(({ value }) => value))];
}

/** The CVE when the text is nothing but one, apart from space and punctuation around it; else ''. */
export function exactCve(text: string): string {
  const bare = String(text || '').replace(DASHES, '-').trim().replace(/^[("'[<]+|[)"'\]>.,;:]+$/g, '').toUpperCase();
  return isCve(bare) ? bare : '';
}
