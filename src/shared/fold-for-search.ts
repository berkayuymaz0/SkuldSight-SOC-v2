// Text folding for search: case, accents and the Turkish dotted/dotless i do not matter.

/** `İstanbul`, `ISTANBUL` and `istanbul` all fold to the same text. */
export function foldForSearch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ı/g, 'i');
}
