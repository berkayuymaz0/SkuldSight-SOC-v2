// Heimdal API yanıtları: ham alanlar burada küçük ve doğrulanmış iç biçime çevrilir.
// Bozuk bir satır yalnız kendini düşürür. Metinler kısaltılır, adresler yalnız http(s) kalır.

import { z } from 'zod';

import { isCve } from '@/core/vulns/cve';

export type VulnLevel = 0 | 1 | 2 | 3;
export type VulnEvidenceKind = 'active' | 'weaponized' | 'poc';
export type VulnPocVerdict = 'trusted' | 'unclear' | 'suspicious' | 'removed' | 'none';

export interface VulnBrief {
  cve: string;
  level: VulnLevel;
  title: string;
  vendor: string;
  product: string;
  cvss: number | null;
  /** Probability, 0 to 1. */
  epss: number | null;
  /** Day it entered CISA KEV, or ''. */
  kev: string;
  kevDue: string;
  ransomware: boolean;
  trending: boolean;
}

export interface VulnEvidence {
  source: string;
  kind: VulnEvidenceKind;
  detail: string;
  url: string;
  date: string;
  count: number;
}

export interface VulnPoc {
  url: string;
  source: string;
  verdict: VulnPocVerdict;
  stars: number;
}

export interface VulnVersions {
  product: string;
  versions: string[];
}

export interface VulnLevelChange {
  kind: string;
  from: VulnLevel;
  to: VulnLevel;
  at: string;
  source: string;
}

export interface VulnDetail extends VulnBrief {
  description: string;
  exposure: '' | 'open' | 'account';
  exposureReason: string;
  /** An official source denies or corrects the exploitation report. */
  conflict: boolean;
  published: string;
  firstActive: string;
  /** Strongest evidence for the current level, in Heimdal's own words (Turkish). */
  reason: string;
  reasonSource: string;
  otherSources: number;
  fixed: VulnVersions[];
  affected: VulnVersions[];
  moreAffected: number;
  evidence: VulnEvidence[];
  /** Records too weak to raise the level (news, community reports); only counted. */
  lowEvidence: number;
  pocs: VulnPoc[];
  morePocs: number;
  events: VulnLevelChange[];
}

export interface VulnEvent {
  id: number;
  cve: string;
  kind: string;
  source: string;
  from: VulnLevel;
  level: VulnLevel;
  at: number;
  title: string;
  vendor: string;
  product: string;
}

const MAX_AFFECTED = 12;
const MAX_VERSIONS = 8;
const MAX_POCS = 10;
const MAX_EVENTS = 20;

/** Optional, so that a field the server leaves out does not drop the row. */
const anything = z.unknown().optional();
const text = (max: number) =>
  anything.transform((value) => {
    const clean = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
    return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
  });
/** CNAs fill empty fields with "n/a". */
const name = text(120).transform((value) => (/^n\/a$/i.test(value) ? '' : value));
const number = (max: number) =>
  anything.transform((value) => (typeof value === 'number' && value >= 0 && value <= max ? value : null));
const flag = anything.transform((value) => value === true || value === 1);
/** `0001-01-01` means unknown on the server. */
const date = anything.transform((value) =>
  typeof value === 'string' && /^(?:19|20)\d{2}-\d{2}-\d{2}/.test(value) && Number.isFinite(Date.parse(value)) ? value : '',
);
const url = anything.transform((value) =>
  typeof value === 'string' && value.length <= 2_000 && /^https?:\/\//i.test(value) && URL.canParse(value) ? value : '',
);
const level = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
const softLevel = anything.transform((value): VulnLevel => (level.safeParse(value).success ? (value as VulnLevel) : 0));
const cveId = z.string().refine(isCve);
/** Unusable rows are left out instead of failing the whole answer. */
const rows = <T extends z.ZodType>(row: T) =>
  anything.transform((value) =>
    (Array.isArray(value) ? value : []).flatMap((item): z.output<T>[] => {
      const parsed = row.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    }),
  );

const briefRow = z.object({
  cve_id: cveId, e_level: level, title: text(300), vendor: name, product: name, cvss: number(10), epss: number(1),
  kev_date: date, kev_due: date, ransomware: flag, trending: flag,
});

function toBrief(row: z.output<typeof briefRow>): VulnBrief {
  return {
    cve: row.cve_id, level: row.e_level, title: row.title, vendor: row.vendor, product: row.product,
    cvss: row.cvss, epss: row.epss, kev: row.kev_date.slice(0, 10), kevDue: row.kev_due.slice(0, 10),
    ransomware: row.ransomware, trending: row.trending,
  };
}

const listSchema = z.object({ total: z.number().int().nonnegative(), items: z.array(z.unknown()) });

export function parseVulnList(raw: unknown): { total: number; items: VulnBrief[] } | null {
  const list = listSchema.safeParse(raw);
  return list.success ? { total: list.data.total, items: rows(briefRow).parse(list.data.items).map(toBrief) } : null;
}

const evidenceRow = z.object({
  source: z.string().min(1).max(60), kind: z.enum(['active', 'weaponized', 'poc']),
  url, detail: text(200), confidence: z.string(), source_date: date,
});
type EvidenceRow = z.output<typeof evidenceRow>;

const versionRow = z.object({
  version: text(60), lessThan: text(80), lessThanOrEqual: text(80),
  status: anything.transform((value) => (typeof value === 'string' ? value : 'affected')),
});

const detailSchema = briefRow.extend({
  description: text(1_200),
  exposure: anything.transform((value): VulnDetail['exposure'] => (value === 'open' || value === 'account' ? value : '')),
  exposure_reason: text(300), conflict: flag, published: date, first_active_at: date,
  evidence: rows(evidenceRow),
  affected: rows(z.object({ vendor: name, product: name, versions: anything })),
  fixed_versions: anything.transform((value) =>
    rows(z.object({ product: name, versions: rows(z.object({ fixed: text(60) })) })).parse((value as { items?: unknown } | null)?.items),
  ),
  poc_repos: rows(z.object({ url, stars: number(1e9), verdict: anything })),
  events: rows(z.object({ kind: z.string().max(40), old_level: softLevel, new_level: softLevel, at: date, source: text(60) })),
});

const KIND_ORDER: Record<VulnEvidenceKind, number> = { active: 0, weaponized: 1, poc: 2 };
const KIND_OF_LEVEL: Record<VulnLevel, VulnEvidenceKind | null> = { 0: null, 1: 'poc', 2: 'weaponized', 3: 'active' };
/** Official and first-hand sources come first; the rest keep the server's order. */
const SOURCE_ORDER = [
  'cisa_kev', 'msrc', 'fortinet', 'cisco', 'paloalto', 'ivanti', 'apple', 'chrome', 'android', 'euvd', 'vulncheck_kev',
  'zeroday_itw', 'cisa_ssvc', 'shadowserver', 'metasploit', 'exploitdb', 'nuclei', 'poc_github',
];
const sourceRank = (source: string): number => {
  const at = SOURCE_ORDER.indexOf(source);
  return at === -1 ? SOURCE_ORDER.length : at;
};

function groupEvidence(list: EvidenceRow[]): VulnEvidence[] {
  const groups = new Map<string, VulnEvidence>();
  for (const { source, kind, detail, url: link, source_date } of list) {
    const key = `${kind}:${source}`;
    const group = groups.get(key);
    if (group) {
      group.count += 1;
    } else {
      groups.set(key, { source, kind, detail, url: link, date: source_date.slice(0, 10), count: 1 });
    }
  }
  return [...groups.values()].sort(
    (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || sourceRank(a.source) - sourceRank(b.source),
  );
}

function versionRange(row: z.output<typeof versionRow>): string {
  if (row.status !== 'affected') {
    return '';
  }
  const bound = row.lessThan ? `< ${row.lessThan}` : row.lessThanOrEqual ? `≤ ${row.lessThanOrEqual}` : '';
  // "0" is how CNAs write "from the first version on".
  const from = /^(?:n\/a|0|\*)$/i.test(row.version) && (bound || row.version !== '0') ? '' : row.version;
  return [from, bound].filter(Boolean).join(' ');
}

function readVersions(raw: unknown): string[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  return rows(versionRow).parse(list).map(versionRange).filter(Boolean);
}

/** One line per product: the same product is often listed once per branch. */
function mergeProducts(list: VulnVersions[]): VulnVersions[] {
  const products = new Map<string, string[]>();
  for (const { product, versions } of list) {
    products.set(product, [...new Set([...(products.get(product) ?? []), ...versions])]);
  }
  return [...products].map(([product, versions]) => ({ product, versions: versions.slice(0, MAX_VERSIONS) }));
}

const POC_VERDICTS: Record<string, VulnPocVerdict> = {
  guvenilir: 'trusted', belirsiz: 'unclear', supheli: 'suspicious', kaldirilmis: 'removed',
};
/** Reviewed by the people who publish them, unlike an arbitrary repository. */
const CURATED = new Set(['metasploit', 'exploitdb', 'nuclei']);
const POC_ORDER: Record<VulnPocVerdict, number> = { trusted: 0, unclear: 2, none: 3, suspicious: 4, removed: 5 };
const pocRank = (poc: VulnPoc): number => (poc.verdict === 'none' && CURATED.has(poc.source) ? 1 : POC_ORDER[poc.verdict]);

function listPocs(row: z.output<typeof detailSchema>, strong: EvidenceRow[]): VulnPoc[] {
  const pocs = new Map<string, VulnPoc>();
  const add = (poc: VulnPoc): void => {
    const key = poc.url.toLowerCase().replace(/\/$/, '');
    if (key && !pocs.has(key)) pocs.set(key, poc);
  };
  for (const repo of row.poc_repos) {
    add({ url: repo.url, source: 'github', verdict: POC_VERDICTS[String(repo.verdict)] ?? 'unclear', stars: repo.stars ?? 0 });
  }
  for (const item of strong) {
    // SSVC and KEV rows say that a PoC exists; their link is not one.
    if (CURATED.has(item.source) || item.source === 'poc_github' || item.source === 'trickest') {
      add({ url: item.url, source: item.source, verdict: 'none', stars: 0 });
    }
  }
  return [...pocs.values()].sort((a, b) => pocRank(a) - pocRank(b) || b.stars - a.stars);
}

export function parseVulnDetail(raw: unknown): VulnDetail | null {
  const parsed = detailSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }
  const row = parsed.data;
  const strong = row.evidence.filter((item) => item.confidence !== 'low');
  const evidence = groupEvidence(strong);
  const decisive = evidence.filter((item) => item.kind === KIND_OF_LEVEL[row.e_level]);
  const affected = mergeProducts(row.affected.map(({ vendor, product, versions }) => ({
    product: product || vendor, versions: readVersions(versions),
  })));
  const pocs = listPocs(row, strong);
  return {
    ...toBrief(row),
    description: row.description, exposure: row.exposure, exposureReason: row.exposure_reason, conflict: row.conflict,
    published: row.published.slice(0, 10), firstActive: row.first_active_at.slice(0, 10),
    reason: decisive[0]?.detail ?? '', reasonSource: decisive[0]?.source ?? '', otherSources: Math.max(0, decisive.length - 1),
    fixed: mergeProducts(row.fixed_versions.map(({ product, versions }) => ({
      product, versions: versions.map(({ fixed }) => fixed).filter(Boolean),
    }))).filter(({ versions }) => versions.length).slice(0, MAX_AFFECTED),
    affected: affected.slice(0, MAX_AFFECTED), moreAffected: Math.max(0, affected.length - MAX_AFFECTED),
    evidence, lowEvidence: row.evidence.length - strong.length,
    pocs: pocs.slice(0, MAX_POCS), morePocs: Math.max(0, pocs.length - MAX_POCS),
    events: row.events.filter(({ at }) => at).slice(0, MAX_EVENTS)
      .map((event) => ({ kind: event.kind, from: event.old_level, to: event.new_level, at: event.at, source: event.source })),
  };
}

const eventRow = z.object({
  id: z.number().int(), cve_id: cveId, kind: z.string().max(40), source: text(60), old_level: softLevel, new_level: level,
  at: date, title: text(300), vendor: name, product: name,
});

export function parseVulnEvents(raw: unknown): VulnEvent[] | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  return rows(eventRow).parse(raw).filter(({ at }) => at).map((event) => ({
    id: event.id, cve: event.cve_id, kind: event.kind, source: event.source, from: event.old_level, level: event.new_level,
    at: Date.parse(event.at), title: event.title, vendor: event.vendor, product: event.product,
  }));
}
