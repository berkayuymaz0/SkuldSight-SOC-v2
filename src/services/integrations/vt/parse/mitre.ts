// VT yanıtlarından MITRE ATT&CK teknik kimliklerini toplar.

import type { MitreTechniques } from './types';

// Dosya attributes'ından mitre_attack_techniques, sigma ve tag alanlarını birleştirir.
export function extractMitreFromFileAttributes(attrs: unknown): MitreTechniques {
  const ids = new Set<string>();
  collectMitreFromAttributes(attrs, ids);
  return { ids: Array.from(ids).sort(), sandboxCount: 0, source: 'object' };
}

// Metin içinden T#### veya T####.### formatında MITRE teknik kimliği ayıklar.
export function mitreIdFromString(s: unknown): string {
  const m = String(s ?? '').match(/\bT\d{4}(?:\.\d{3})?\b/);
  return m ? m[0] : '';
}

// VT attributes içindeki MITRE referanslarını verilen Set'e ekler.
export function collectMitreFromAttributes(attrs: unknown, intoSet: Set<string>): void {
  if (!attrs || typeof attrs !== 'object') {
    return;
  }
  const a = attrs as Record<string, unknown>;
  const top = a.mitre_attack_techniques;
  if (Array.isArray(top)) {
    top.forEach((x) => {
      const row = x as { id?: string; technique_id?: string } | null;
      const id = row && (row.id || row.technique_id);
      if (id) {
        intoSet.add(String(id));
      }
    });
  }
  const sigm = a.sigma_analysis_results;
  if (Array.isArray(sigm)) {
    sigm.forEach((row) => {
      const r = row as { mitre_attack_techniques?: unknown[] } | null;
      const mt = r?.mitre_attack_techniques;
      if (Array.isArray(mt)) {
        mt.forEach((x) => {
          const t = x as { id?: string; technique_id?: string } | null;
          const id = t && (t.id || t.technique_id);
          if (id) {
            intoSet.add(String(id));
          }
        });
      }
    });
  }
  const sigMatches = a.signature_matches;
  if (Array.isArray(sigMatches)) {
    sigMatches.forEach((row) => {
      const r = row as { mitre_attack_techniques?: unknown[] } | null;
      const mt = r?.mitre_attack_techniques;
      if (Array.isArray(mt)) {
        mt.forEach((x) => {
          const t = x as { id?: string; technique_id?: string } | null;
          const id = t && (t.id || t.technique_id);
          if (id) {
            intoSet.add(String(id));
          }
        });
      }
    });
  }
  const tags = a.tags;
  if (Array.isArray(tags)) {
    tags.forEach((tag) => {
      const id = mitreIdFromString(tag);
      if (id) {
        intoSet.add(id);
      }
    });
  }
}

// /behaviours yanıtından sandbox davranış kayıtlarındaki MITRE tekniklerini toplar.
export function extractMitreFromBehavioursJson(json: unknown): MitreTechniques {
  const j = json as { data?: unknown[] };
  const data = j?.data;
  const ids = new Set<string>();
  if (!Array.isArray(data)) {
    return { ids: [], sandboxCount: 0 };
  }
  for (let i = 0; i < data.length; i++) {
    const row = data[i] as { attributes?: unknown } | null;
    collectMitreFromAttributes(row?.attributes, ids);
  }
  return { ids: Array.from(ids).sort(), sandboxCount: data.length };
}
