// Backdated chrome.storage.local payloads seeded before capture.
//
// Live scans against mock-api.mjs only produce "today" activity, which leaves the Analytics
// dashboard trend/heatmap almost empty. These fixtures backfill an analyst's recent history.
// Shapes follow src/shared/scan-events.ts, src/shared/analytics.ts,
// src/messaging/protocol.ts (historyEntrySchema) and src/core/schemas/feeds.ts.

import { DEMO_IOCS } from './mock-responses.mjs';

/** Events are kept for 60 days (SCAN_EVENTS_DAYS_KEEP); stay inside the window. */
const HISTORY_DAYS = 56;

const NOW = Date.now();
const DAY_MS = 86_400_000;

/** Deterministic PRNG so re-running the pipeline produces identical charts. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function dayKeyFromTs(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const IOC_POOL = [
  { ioc: DEMO_IOCS.ipMalicious, kind: 'ip', verdict: 'malicious' },
  { ioc: DEMO_IOCS.ipSuspicious, kind: 'ip', verdict: 'suspicious' },
  { ioc: DEMO_IOCS.ipClean, kind: 'ip', verdict: 'clean' },
  { ioc: '192.175.48.91', kind: 'ip', verdict: 'malicious' },
  { ioc: '192.31.196.140', kind: 'ip', verdict: 'clean' },
  { ioc: '192.52.193.77', kind: 'ip', verdict: 'clean' },
  { ioc: DEMO_IOCS.domainMalicious, kind: 'domain', verdict: 'malicious' },
  { ioc: DEMO_IOCS.domainClean, kind: 'domain', verdict: 'clean' },
  { ioc: 'update-delivery.example.com', kind: 'domain', verdict: 'malicious' },
  { ioc: 'stats-collector.example.com', kind: 'domain', verdict: 'suspicious' },
  { ioc: 'assets.example.com', kind: 'domain', verdict: 'clean' },
  { ioc: 'mail.example.com', kind: 'domain', verdict: 'clean' },
  { ioc: DEMO_IOCS.urlSuspicious, kind: 'url', verdict: 'suspicious' },
  { ioc: 'https://cdn-update-check.example.com/pkg/setup.msi', kind: 'url', verdict: 'malicious' },
  { ioc: 'https://docs.example.com/runbooks/triage', kind: 'url', verdict: 'clean' },
  { ioc: DEMO_IOCS.hashMalicious, kind: 'file', verdict: 'malicious' },
  { ioc: '3395856ce81f2b7382dee72602f798b642f14140', kind: 'file', verdict: 'malicious' },
  { ioc: 'd41d8cd98f00b204e9800998ecf8427e', kind: 'file', verdict: 'clean' },
];

const SOURCES = ['popup', 'content', 'context', 'batch', 'sidepanel'];

function peersFor(kind, verdict, rand) {
  const peers = [{ id: 'vt', status: 'ok', score: verdict === 'malicious' ? 14 : verdict === 'suspicious' ? 5 : 0 }];
  if (kind === 'ip') {
    peers.push({
      id: 'abuse',
      status: 'ok',
      score: verdict === 'malicious' ? 100 : verdict === 'suspicious' ? 43 : 0,
    });
  }
  if (kind !== 'file') {
    // USOM is async and occasionally times out in the field; keep a realistic sprinkle.
    peers.push(rand() > 0.94 ? { id: 'usom', status: 'error', errorKey: 'errorPeerTimeout' } : { id: 'usom', status: 'ok' });
  }
  return peers;
}

/** Weekday-heavy activity so the calendar heatmap reads like real SOC shift work. */
function eventsPerDay(dayOffset, rand) {
  const weekday = new Date(NOW - dayOffset * DAY_MS).getDay();
  if (weekday === 0 || weekday === 6) return Math.floor(rand() * 3);
  const base = 3 + Math.floor(rand() * 7);
  return rand() > 0.85 ? base + 6 : base;
}

function buildScanEvents() {
  const rand = mulberry32(0x5c01d);
  const events = [];
  for (let dayOffset = HISTORY_DAYS - 1; dayOffset >= 1; dayOffset--) {
    const count = eventsPerDay(dayOffset, rand);
    for (let i = 0; i < count; i++) {
      const pick = IOC_POOL[Math.floor(rand() * IOC_POOL.length)];
      // Office hours 08:00-19:00 local.
      const hour = 8 + Math.floor(rand() * 11);
      const minute = Math.floor(rand() * 60);
      const day = new Date(NOW - dayOffset * DAY_MS);
      day.setHours(hour, minute, Math.floor(rand() * 60), 0);
      events.push({
        v: 1,
        id: `evt-demo-${dayOffset}-${i}`,
        ts: day.getTime(),
        ioc: pick.ioc,
        kind: pick.kind,
        verdict: pick.verdict,
        source: SOURCES[Math.floor(rand() * SOURCES.length)],
        durationMs: 600 + Math.floor(rand() * 2_600),
        peers: peersFor(pick.kind, pick.verdict, rand),
      });
    }
  }
  // Newest first — matches appendScanEventToList ordering.
  return events.sort((a, b) => b.ts - a.ts);
}

export const DEMO_SCAN_EVENTS = buildScanEvents();

/** Analytics aggregates are derived from the same events so KPIs and charts agree. */
function buildAnalytics(events) {
  const analytics = {
    version: 2,
    totalScans: events.length,
    threats: { malicious: 0, suspicious: 0, clean: 0 },
    byKind: { ip: 0, domain: 0, url: 0, file: 0 },
    abuse: { lookups: 0, high: 0, elevated: 0 },
    byDay: {},
    lastUpdated: NOW,
  };
  for (const e of events) {
    const level = e.verdict === 'malicious' ? 'malicious' : e.verdict === 'suspicious' ? 'suspicious' : 'clean';
    analytics.threats[level] += 1;
    if (analytics.byKind[e.kind] != null) analytics.byKind[e.kind] += 1;
    const key = dayKeyFromTs(e.ts);
    analytics.byDay[key] = (analytics.byDay[key] ?? 0) + 1;
    if (e.kind === 'ip') {
      analytics.abuse.lookups += 1;
      if (level === 'malicious') analytics.abuse.high += 1;
      else if (level === 'suspicious') analytics.abuse.elevated += 1;
    }
  }
  return analytics;
}

export const DEMO_ANALYTICS = buildAnalytics(DEMO_SCAN_EVENTS);

/* -------------------------------------------------------------- Recent history */

const VT_STATS_MALICIOUS = { malicious: 14, suspicious: 3, undetected: 22, harmless: 55, timeout: 0 };
const VT_STATS_SUSPICIOUS = { malicious: 2, suspicious: 5, undetected: 29, harmless: 58, timeout: 0 };
const VT_STATS_CLEAN = { malicious: 0, suspicious: 0, undetected: 32, harmless: 62, timeout: 0 };

function historyEntry({ ioc, kind, threatLevel, stats, hoursAgo, label }) {
  return {
    ts: NOW - hoursAgo * 3_600_000,
    ioc,
    kind,
    threatLevel,
    threatLevelVt: threatLevel,
    stats,
    permalink: `https://www.virustotal.com/gui/${kind === 'ip' ? 'ip-address' : kind}/${encodeURIComponent(ioc)}`,
    ...(label ? { threatContext: { suggestedLabel: label } } : {}),
  };
}

export const DEMO_RECENT_HISTORY = [
  historyEntry({ ioc: DEMO_IOCS.domainMalicious, kind: 'domain', threatLevel: 'malicious', stats: { malicious: 11, suspicious: 2, undetected: 25, harmless: 56, timeout: 0 }, hoursAgo: 1.4, label: 'phishing.credential-harvest' }),
  historyEntry({ ioc: DEMO_IOCS.hashMalicious, kind: 'file', threatLevel: 'malicious', stats: { malicious: 63, suspicious: 0, undetected: 4, harmless: 0, timeout: 0 }, hoursAgo: 2.7, label: 'virus.eicar/test' }),
  historyEntry({ ioc: DEMO_IOCS.urlSuspicious, kind: 'url', threatLevel: 'suspicious', stats: { malicious: 6, suspicious: 4, undetected: 30, harmless: 54, timeout: 0 }, hoursAgo: 4.1, label: 'phishing.fake-portal' }),
  historyEntry({ ioc: DEMO_IOCS.ipSuspicious, kind: 'ip', threatLevel: 'suspicious', stats: VT_STATS_SUSPICIOUS, hoursAgo: 6.5 }),
  historyEntry({ ioc: 'update-delivery.example.com', kind: 'domain', threatLevel: 'malicious', stats: { malicious: 7, suspicious: 1, undetected: 28, harmless: 58, timeout: 0 }, hoursAgo: 9.2, label: 'trojan.downloader' }),
  historyEntry({ ioc: DEMO_IOCS.ipClean, kind: 'ip', threatLevel: 'clean', stats: VT_STATS_CLEAN, hoursAgo: 11.8 }),
  historyEntry({ ioc: DEMO_IOCS.domainClean, kind: 'domain', threatLevel: 'clean', stats: { malicious: 0, suspicious: 0, undetected: 28, harmless: 66, timeout: 0 }, hoursAgo: 20.4 }),
  historyEntry({ ioc: '192.175.48.91', kind: 'ip', threatLevel: 'malicious', stats: VT_STATS_MALICIOUS, hoursAgo: 26.1, label: 'botnet.mirai' }),
];

/* --------------------------------------------------------------- Batch history */

const BATCH_CSV_HEADER =
  'source_file,line_no,input_raw,status,ioc,type,threat,mal,susp,und,harmless,detected_engines,total_engines,ratio,permalink';

function batchCsv(fileName, rows) {
  return [
    BATCH_CSV_HEADER,
    ...rows.map((r, i) =>
      [fileName, i + 1, r.ioc, 'done', r.ioc, r.kind, r.threat, r.mal, r.susp, 22, 55, r.mal, 94, `${r.mal}/94`, ''].join(','),
    ),
  ].join('\n');
}

function batchEntry({ fileName, hoursAgo, counts, top }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return {
    fileName,
    total,
    ts: NOW - hoursAgo * 3_600_000,
    counts,
    topRiskItems: top.map((t) => ({ ioc: t.ioc, threatLevel: t.threat })),
    csv: batchCsv(fileName, top),
    csvFileName: fileName.replace(/\.[^.]+$/, '') + '-skuldsight.csv',
    csvTruncated: false,
  };
}

export const DEMO_BATCH_HISTORY = [
  batchEntry({
    fileName: 'firewall-blocklist.txt',
    hoursAgo: 3.2,
    counts: { malicious: 18, suspicious: 7, clean: 71, error: 2, empty: 0 },
    top: [
      { ioc: DEMO_IOCS.ipMalicious, kind: 'ip', threat: 'malicious', mal: 14, susp: 3 },
      { ioc: '192.175.48.91', kind: 'ip', threat: 'malicious', mal: 12, susp: 2 },
      { ioc: DEMO_IOCS.ipSuspicious, kind: 'ip', threat: 'suspicious', mal: 2, susp: 5 },
    ],
  }),
  batchEntry({
    fileName: 'phish-report-iocs.csv',
    hoursAgo: 27.5,
    counts: { malicious: 9, suspicious: 4, clean: 23, error: 0, empty: 1 },
    top: [
      { ioc: DEMO_IOCS.domainMalicious, kind: 'domain', threat: 'malicious', mal: 11, susp: 2 },
      { ioc: 'update-delivery.example.com', kind: 'domain', threat: 'malicious', mal: 7, susp: 1 },
      { ioc: DEMO_IOCS.urlSuspicious, kind: 'url', threat: 'suspicious', mal: 6, susp: 4 },
    ],
  }),
  batchEntry({
    fileName: 'edr-hashes.txt',
    hoursAgo: 74.1,
    counts: { malicious: 6, suspicious: 1, clean: 41, error: 1, empty: 0 },
    top: [
      { ioc: DEMO_IOCS.hashMalicious, kind: 'file', threat: 'malicious', mal: 63, susp: 0 },
      { ioc: '3395856ce81f2b7382dee72602f798b642f14140', kind: 'file', threat: 'malicious', mal: 58, susp: 1 },
    ],
  }),
  batchEntry({
    fileName: 'weekly-proxy-domains.csv',
    hoursAgo: 122.8,
    counts: { malicious: 4, suspicious: 11, clean: 96, error: 0, empty: 3 },
    top: [
      { ioc: 'stats-collector.example.com', kind: 'domain', threat: 'suspicious', mal: 3, susp: 4 },
      { ioc: 'assets.example.com', kind: 'domain', threat: 'clean', mal: 0, susp: 0 },
    ],
  }),
];

/* ------------------------------------------------------------------- News feed */

// Headlines are intentionally generic: no real organisation is named as a victim or actor.
const NEWS_ITEMS = [
  { title: 'Botnet operators shift command infrastructure to residential proxy networks', source: 'BleepingComputer', category: 'general', minutesAgo: 34, summary: 'Operators rotate through short-lived residential exit nodes, shrinking the useful lifetime of IP-based blocklists.' },
  { title: 'Phishing kits add real-time MFA relay to bypass one-time codes', source: 'The Hacker News', category: 'general', minutesAgo: 96, summary: 'Attacker-in-the-middle kits proxy the legitimate login flow, capturing session cookies after the second factor.' },
  { title: 'Analysis: loader family adds sandbox checks before staging payloads', source: 'Krebs on Security', category: 'research', minutesAgo: 158, summary: 'The loader delays execution and probes for analysis artefacts before contacting its second-stage host.' },
  { title: 'Exposed backup appliances remain a leading initial access vector', source: 'SecurityWeek', category: 'general', minutesAgo: 221, summary: 'Internet-facing backup consoles continue to be reached through default credentials and unpatched CVEs.' },
  { title: 'USOM: zararlı bağlantı listesine yeni kimlik avı alan adları eklendi', source: 'USOM', category: 'government', minutesAgo: 284, summary: 'Ulusal listeye eklenen alan adları kurum oturum açma sayfalarını taklit ediyor.' },
  { title: 'Threat actors abuse legitimate update channels to deliver signed loaders', source: 'CyberScoop', category: 'general', minutesAgo: 352, summary: 'Compromised update endpoints served signed binaries, delaying detection by endpoint controls.' },
  { title: 'Credential stuffing volume climbs against exposed SSH services', source: 'BleepingComputer', category: 'general', minutesAgo: 430, summary: 'Honeypot telemetry shows sustained brute-force pressure from a small set of hosting ranges.' },
  { title: 'Report: median dwell time falls as EDR coverage widens', source: 'SecurityWeek', category: 'general', minutesAgo: 508, summary: 'Faster containment is attributed to broader endpoint telemetry and automated isolation playbooks.' },
  { title: 'New research details DNS tunnelling used for low-and-slow exfiltration', source: 'Krebs on Security', category: 'research', minutesAgo: 604, summary: 'Queries were spread across many subdomains to stay under volumetric alerting thresholds.' },
  { title: 'Malvertising campaign redirects software searches to cloned download pages', source: 'The Hacker News', category: 'general', minutesAgo: 712, summary: 'Cloned pages mirror vendor branding and serve installers bundled with a remote access tool.' },
  { title: 'Defenders urged to review outbound egress rules after C2 tooling update', source: 'CyberScoop', category: 'general', minutesAgo: 820, summary: 'Newer beacons blend into ordinary HTTPS traffic, making egress allowlists more valuable than payload signatures.' },
  { title: 'USOM: kritik altyapı kurumları için yeni yapılandırma önerileri', source: 'USOM', category: 'government', minutesAgo: 918, summary: 'Yayımlanan rehber, uzaktan erişim ve yedekleme sistemleri için sıkılaştırma adımlarını içeriyor.' },
];

export const DEMO_NEWS_CACHE = NEWS_ITEMS.map((item) => ({
  title: item.title,
  link: `https://www.example.com/news/${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60)}`,
  pubDate: new Date(NOW - item.minutesAgo * 60_000).toISOString(),
  source: item.source,
  summary: item.summary,
  category: item.category,
}));

export const DEMO_NEWS_FETCHED_AT = NOW - 6 * 60_000;
