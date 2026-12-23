// VT relationship preview API yolları ve yanıt ayrıştırması.

import type { RelPreview, RelPreviewConfig, RelPreviewItem } from './types';

// IoC türüne göre VT v3 relationship preview endpoint yolunu oluşturur.
export function relationshipPreviewPath(
  kind: string,
  objectId: string,
  cfg: RelPreviewConfig,
): string {
  const rel = cfg.relationship;
  const lim = Number(cfg.limit) > 0 ? Number(cfg.limit) : 5;
  const q = `?limit=${encodeURIComponent(String(lim))}`;
  const id = encodeURIComponent(objectId);
  switch (kind) {
    case 'file':
      return `/files/${id}/${encodeURIComponent(rel)}${q}`;
    case 'ip':
      return `/ip_addresses/${id}/${encodeURIComponent(rel)}${q}`;
    case 'domain':
      return `/domains/${id}/${encodeURIComponent(rel)}${q}`;
    case 'url':
      return `/urls/${id}/${encodeURIComponent(rel)}${q}`;
    default:
      return '';
  }
}

// Resolution iki uçludur (host ↔ IP): taranan taraf değil, karşı taraf gösterilir.
function resolutionPointsToIp(parentKind: string): boolean {
  return parentKind === 'domain';
}

// DNS resolution girdisinden, üst nesnenin karşı ucunu (hostname veya IP) çıkarır.
export function resolutionItemLabel(entry: unknown, parentKind = ''): string {
  if (!entry || typeof entry !== 'object') {
    return '';
  }
  const e = entry as { id?: unknown; attributes?: Record<string, unknown> };
  const attrs = e.attributes || {};
  const hostName = attrs.host_name || attrs.hostname || attrs.host;
  const address = attrs.ip_address || attrs.ip;
  const host = (resolutionPointsToIp(parentKind) ? address || hostName : hostName || address) || '';
  if (host) {
    return String(host);
  }
  return e.id != null ? String(e.id) : '';
}

// Relationship preview JSON'unu RelPreview struct'ına dönüştürür.
export function parseRelationshipPreviewResponse(
  kind: string,
  relationship: string,
  json: unknown,
): RelPreview {
  const j = json as {
    meta?: { count?: unknown };
    data?: Array<{
      type?: string;
      id?: unknown;
      attributes?: Record<string, unknown>;
    }>;
  };
  const meta = j?.meta;
  const count = meta?.count != null ? Number(meta.count) : null;
  const data = j?.data;
  const items: RelPreviewItem[] = [];
  if (!Array.isArray(data)) {
    return { relationship, items: [], count };
  }
  for (let i = 0; i < data.length; i++) {
    const entry = data[i];
    if (!entry) {
      continue;
    }
    let label = '';
    const typ = String(entry.type || '');
    if (typ === 'resolution') {
      label = resolutionItemLabel(entry, kind);
    } else {
      label = entry.id != null ? String(entry.id) : resolutionItemLabel(entry);
    }
    label = String(label || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!label) {
      continue;
    }
    const attrs = entry.attributes || {};
    // VT v3: resolution nesnesi sayaçları uç başına ayrı, önekli alanlarda taşır.
    const relStats = (typ === 'resolution'
      ? attrs[resolutionPointsToIp(kind)
          ? 'ip_address_last_analysis_stats'
          : 'host_name_last_analysis_stats']
      : attrs.last_analysis_stats) as Record<string, unknown> | undefined;
    items.push({
      label,
      iocKind: inferRelItemKind(typ, entry, kind),
      malicious: relStats ? Number(relStats.malicious) || 0 : 0,
      suspicious: relStats ? Number(relStats.suspicious) || 0 : 0,
    });
  }
  return { relationship, items, count };
}

// Relationship öğesinin IoC türünü (ip, domain, url, file) çıkarır veya tahmin eder.
export function inferRelItemKind(
  entryType: string,
  entry: { type?: string; id?: unknown },
  parentKind: string,
): string {
  const typ = String(entryType || entry.type || '').toLowerCase();
  if (typ === 'ip_address' || typ === 'ip') {
    return 'ip';
  }
  if (typ === 'domain') {
    return 'domain';
  }
  if (typ === 'url') {
    return 'url';
  }
  if (typ === 'file') {
    return 'file';
  }
  if (typ === 'resolution') {
    return resolutionPointsToIp(parentKind) ? 'ip' : 'domain';
  }
  const id = entry.id != null ? String(entry.id) : '';
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(id) || id.indexOf(':') >= 0) {
    return 'ip';
  }
  if (/^[a-f0-9]{32,64}$/i.test(id)) {
    return 'file';
  }
  if (id.indexOf('http') === 0) {
    return 'url';
  }
  return 'domain';
}
