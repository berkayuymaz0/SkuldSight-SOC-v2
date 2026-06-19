// Haber öğesi benzersiz karşılaştırma anahtarı (link veya başlık).

/** uniqueNewsKey girdisi — storage ve UI feed öğeleriyle uyumlu minimal tip. */
export type NewsKeyInput =
  | {
      link?: string | undefined;
      title?: string | undefined;
    }
  | null
  | undefined;

/** Haber öğesi için benzersiz karşılaştırma anahtarı üretir (link veya başlık). */
export function uniqueNewsKey(item: NewsKeyInput): string {
  const link = item?.link ? String(item.link).trim() : '';
  const title = item?.title ? String(item.title).trim() : '';
  return (link || title).slice(0, 1200);
}
