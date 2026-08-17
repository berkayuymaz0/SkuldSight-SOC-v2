// Haber kaynak rozeti HSL hue eşlemesi (Chrome-free).

import {
  getCatalogSourceByName,
  type NewsSourceDefinition,
} from '@/shared/news-sources';

/** Kaynak rozeti renk tonu (HSL hue, 0–359). */
const NEWS_SOURCE_TAG_HUES: Readonly<Record<string, number>> = {
  bleepingcomputer: 25,
  cyberscoop: 217,
  krebsonsecurity: 0,
  securityweek: 270,
  thehackernews: 152,
  talos: 199,
  'sans-isc': 45,
  malwarebytes: 280,
  unit42: 173,
  crowdstrike: 348,
  thedfirreport: 38,
  eset: 116,
  huntress: 291,
  rapid7: 14,
  'sentinel-labs': 205,
  proofpoint: 330,
  usom: 8,
};

function hashStringHue(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash % 360;
}

/** Popup haber kartı kaynak rozeti için HSL hue değeri. */
export function newsSourceTagHue(sourceName: string): number {
  const entry = getCatalogSourceByName(sourceName);
  if (entry && NEWS_SOURCE_TAG_HUES[entry.id] != null) {
    return NEWS_SOURCE_TAG_HUES[entry.id]!;
  }
  const fallbackKey = entry?.id ?? (sourceName.trim().toLowerCase() || 'news');
  return hashStringHue(fallbackKey);
}

/** Test için katalog kaynağı hue eşlemesi. */
export function newsSourceTagHueForCatalogEntry(entry: NewsSourceDefinition): number {
  return NEWS_SOURCE_TAG_HUES[entry.id] ?? hashStringHue(entry.id);
}
