/** USOM kaydı için id, slug veya başlık tabanlı benzersiz anahtar üretir. */
export interface UsomKeyItem {
  id?: number | string | null;
  slug?: string | null;
  title?: string | null;
}

export function usomItemKey(item: UsomKeyItem | null | undefined): string {
  if (!item || typeof item !== 'object') {
    return '';
  }
  if (item.id != null && item.id !== '') {
    return `id:${String(item.id)}`;
  }
  if (item.slug) {
    return `slug:${String(item.slug)}`;
  }
  return `title:${String(item.title || '').trim()}`;
}
