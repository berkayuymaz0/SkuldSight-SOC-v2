// Heimdal (zafiyet takibi) için arayüz ve servislerin ortak sabitleri ve yardımcıları.

import type { VulnLevel } from '@/core/schemas/vulns';

import { HEIMDAL_ORIGIN } from './origin';

export { HEIMDAL_ORIGIN } from './origin';
export { exactCve, findCveRanges, findCves, isCve, mayContainCve } from '@/core/vulns/cve';
export type {
  VulnBrief, VulnDetail, VulnEvidence, VulnEvidenceKind, VulnLevel, VulnPocVerdict, VulnVersions,
} from '@/core/schemas/vulns';

export const MAX_WATCHED = 50;
/** Search text goes to the server, so it stays as short as a product name or a CVE. */
export const MAX_VULN_QUERY = 100;

export interface VulnPrefs {
  enabled: boolean;
  /** Lowest level that notifies; 0 = no notifications at all. The server takes one threshold. */
  minLevel: VulnLevel;
  trending: boolean;
}

export const DEFAULT_VULN_PREFS: VulnPrefs = { enabled: false, minLevel: 2, trending: true };

export function readVulnPrefs(raw: unknown): VulnPrefs {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Partial<VulnPrefs>;
  const minLevel = [0, 1, 2, 3].includes(saved.minLevel as number) ? (saved.minLevel as VulnLevel) : DEFAULT_VULN_PREFS.minLevel;
  return { enabled: saved.enabled === true, minLevel, trending: saved.trending !== false && minLevel > 0 };
}

/** `failed` = the browser's push service or Heimdal could not be reached; `unsupported` = old browser. */
export type VulnPushStatus = 'off' | 'on' | 'failed' | 'unsupported';

export interface VulnInboxEntry {
  id: string;
  cve: string;
  kind: 'level' | 'trend' | 'kev' | 'kevDue';
  /** Null when a summary push named the CVE without its level. */
  level: VulnLevel | null;
  /** Level before the change, when it is known. */
  from: VulnLevel | null;
  title: string;
  product: string;
  reason: string;
  /** KEV patch deadline; only on `kevDue`. */
  due?: string;
  at: number;
  read: boolean;
}

export interface VulnWatch {
  cve: string;
  level: VulnLevel;
  title: string;
  product: string;
  kev: string;
  kevDue: string;
  /** Deadline that was already announced. */
  remindedDue: string;
  addedAt: number;
}

export interface VulnState {
  prefs: VulnPrefs;
  push: VulnPushStatus;
  inbox: VulnInboxEntry[];
  watch: VulnWatch[];
}

export function heimdalUrlFor(cve = ''): string {
  return cve ? `${HEIMDAL_ORIGIN}/?cve=${encodeURIComponent(cve)}` : `${HEIMDAL_ORIGIN}/`;
}

/** "Vendor Product"; only the product when one name starts with the other (same rule as the site). */
export function vulnProduct({ vendor, product }: { vendor: string; product: string }): string {
  const [first, second] = [vendor, product].map((value) => (/^n\/a$/i.test(value.trim()) ? '' : value.trim())) as [string, string];
  const [a, b] = [first.toLowerCase(), second.toLowerCase()];
  return a && b && (a.startsWith(b) || b.startsWith(a)) ? second : [first, second].filter(Boolean).join(' ');
}

export const VULN_LEVEL_KEYS = ['vulnLevel0', 'vulnLevel1', 'vulnLevel2', 'vulnLevel3'] as const;

const SOURCE_NAMES: Record<string, string> = {
  cisa_kev: 'CISA KEV', cisa_ssvc: 'CISA SSVC', metasploit: 'Metasploit', nuclei: 'Nuclei', exploitdb: 'Exploit-DB',
  poc_github: 'PoC-in-GitHub', github: 'GitHub', euvd: 'ENISA EUVD', msrc: 'Microsoft MSRC', vulncheck_kev: 'VulnCheck KEV',
  fortinet: 'Fortinet PSIRT', cisco: 'Cisco PSIRT', paloalto: 'Palo Alto PSIRT', circl: 'CIRCL', circl_kev: 'CIRCL KEV',
  shadowserver: 'Shadowserver', cvemon: 'Intruder cvemon', zeroday_itw: 'Project Zero 0-day ITW', certcc: 'CERT/CC',
  jpcert: 'JPCERT/CC', ivanti: 'Ivanti PSIRT', apple: 'Apple', chrome: 'Chrome Releases', android: 'Android',
  certfr: 'CERT-FR', cisa_ics: 'CISA ICS', trickest: 'Trickest', cna_exploits: 'CNA', rapid7: 'Rapid7 Labs',
  cvelist: 'CVE Program', vulnrichment: 'CISA Vulnrichment', nvd: 'NVD', epss: 'FIRST EPSS', zdi: 'Zero Day Initiative',
};
export const vulnSourceName = (source: string): string => (Object.hasOwn(SOURCE_NAMES, source) ? SOURCE_NAMES[source]! : source);

/** Levels asked for without a click: the CVEs in the news. */
export const MAX_VULN_LEVELS = 30;

/** What a web page's content script may learn about a CVE. */
export interface VulnCard {
  cve: string;
  level: VulnLevel;
  title: string;
  product: string;
  reason: string;
  otherSources: number;
}

export const VULN_ERROR_KEYS = {
  disabled: 'vulnErrDisabled',
  network: 'vulnErrNetwork',
  rateLimited: 'vulnErrRateLimited',
  server: 'vulnErrServer',
  notFound: 'vulnErrNotFound',
  watchFull: 'vulnErrWatchFull',
} as const;
