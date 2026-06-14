// VT GUI permalink URL'lerini IoC türüne göre üretir.

import type { VtJson } from './types';

// VT web arayüzünde IoC'yi açmak için gui permalink URL'si oluşturur.
export function guiPermalink(kind: string, data: unknown, fallback?: string): string {
  const d = (data as VtJson)?.data;
  if (!d) {
    return fallback || 'https://www.virustotal.com/gui/home/upload';
  }
  const id = encodeURIComponent(d.id || '');
  switch (kind) {
    case 'ip':
      return `https://www.virustotal.com/gui/ip-address/${id}`;
    case 'domain':
      return `https://www.virustotal.com/gui/domain/${id}`;
    case 'file': {
      const sha256 = d.attributes?.sha256;
      const h = sha256 || d.id || fallback;
      return `https://www.virustotal.com/gui/file/${encodeURIComponent(String(h))}`;
    }
    case 'url':
      return `https://www.virustotal.com/gui/url/${id}`;
    default:
      return 'https://www.virustotal.com/gui/home/upload';
  }
}
