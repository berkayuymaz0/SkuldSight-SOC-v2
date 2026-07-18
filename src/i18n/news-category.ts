// News kategori etiketleri (popup + options ortak).

import { t } from '@/i18n';
import type { NewsSourceCategory } from '@/shared/news-sources';

/** Katalog kategori kimliğini lokalize etiket metnine çevirir. */
export function newsSourceCategoryLabel(category: NewsSourceCategory): string {
  switch (category) {
    case 'vendor':
      return t('optNewsSourceCatVendor');
    case 'research':
      return t('optNewsSourceCatResearch');
    case 'government':
      return t('optNewsSourceCatGovernment');
    default:
      return t('optNewsSourceCatGeneral');
  }
}
