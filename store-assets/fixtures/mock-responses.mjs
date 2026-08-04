// Canned VirusTotal / AbuseIPDB / USOM responses served by mock-api.mjs.
//
// IoC choices are constrained by the product's own validators:
//   - IPv4 must pass isPublicRoutableIpv4 (src/core/ioc/validate/ip.ts), which rejects the
//     RFC 5737 documentation blocks (198.51.100/24, 203.0.113/24). The live-scanned IPs below
//     therefore come from IANA special-purpose blocks that belong to no organisation:
//     192.175.48/24 (AS112, RFC 7534), 192.31.196/24 (AS112-v2, RFC 7535), 192.52.193/24 (AMT, RFC 7450).
//   - Domains must resolve to a PSL-registrable name (isDomainToken), so example.com subdomains
//     are used: reserved for documentation by RFC 2606, guaranteed to belong to nobody.
//   - The file hash is EICAR, the industry-standard harmless test sample.

const NOW = Date.now();
const hoursAgo = (h) => Math.floor((NOW - h * 3_600_000) / 1000);
const daysAgo = (d) => Math.floor((NOW - d * 86_400_000) / 1000);
const isoDaysAgo = (d) => new Date(NOW - d * 86_400_000).toISOString();

/** Demo indicators shared by the mock server, the seeded history and the demo page. */
export const DEMO_IOCS = {
  ipMalicious: '192.175.48.17',
  ipSuspicious: '192.31.196.88',
  ipClean: '192.52.193.24',
  domainMalicious: 'cdn-update-check.example.com',
  domainClean: 'docs.example.com',
  urlSuspicious: 'https://portal-login.example.com/session/verify?ref=8f31a',
  hashMalicious: '44d88612fea8a8f36de82e1278abb02f',
};

export const DEMO_VT_HANDLE = 'skuldsight-demo';

/* ------------------------------------------------------------------ VirusTotal */

/** Engine verdict map — drives threat context labels and the Analyst engine breakdown. */
function engineResults(entries, harmlessCount) {
  const out = {};
  for (const [engine, [category, result]] of Object.entries(entries)) {
    out[engine] = { category, engine_name: engine, result, method: 'blacklist' };
  }
  for (let i = 0; i < harmlessCount; i++) {
    const name = `Engine ${String(i + 1).padStart(2, '0')}`;
    out[name] = { category: 'harmless', engine_name: name, result: 'clean', method: 'blacklist' };
  }
  return out;
}

const VT_IP_MALICIOUS = {
  data: {
    type: 'ip_address',
    id: DEMO_IOCS.ipMalicious,
    attributes: {
      last_analysis_stats: { malicious: 14, suspicious: 3, undetected: 22, harmless: 55, timeout: 0 },
      last_analysis_results: engineResults(
        {
          Abusix: ['malicious', 'malware'],
          Alphasoc: ['malicious', 'malware'],
          Certego: ['malicious', 'malware'],
          CRDF: ['malicious', 'malicious'],
          'CyRadar': ['malicious', 'malware'],
          Fortinet: ['malicious', 'malware'],
          'G-Data': ['malicious', 'malware'],
          Lionic: ['malicious', 'malware'],
          Quttera: ['suspicious', 'suspicious'],
          Sophos: ['malicious', 'malware'],
          Webroot: ['suspicious', 'suspicious'],
        },
        18,
      ),
      reputation: -63,
      last_analysis_date: hoursAgo(6),
      asn: 112,
      as_owner: 'Documentation Range (AS112)',
      network: '192.175.48.0/24',
      country: 'NL',
      continent: 'EU',
      jarm: '29d3fd00029d29d00042d43d00041d5de67cc9954cc85372523050f20b5007',
      tags: ['c2', 'botnet'],
      total_votes: { harmless: 2, malicious: 41 },
      popular_threat_classification: {
        suggested_threat_label: 'botnet.mirai',
        popular_threat_name: [{ value: 'mirai', count: 11 }, { value: 'gafgyt', count: 4 }],
        popular_threat_category: [{ value: 'botnet', count: 12 }, { value: 'trojan', count: 5 }],
      },
    },
  },
};

const VT_IP_SUSPICIOUS = {
  data: {
    type: 'ip_address',
    id: DEMO_IOCS.ipSuspicious,
    attributes: {
      // vtThreatFromStats escalates to malicious as soon as malicious > 0, so a genuinely
      // suspicious verdict needs the malicious bucket empty.
      last_analysis_stats: { malicious: 0, suspicious: 5, undetected: 29, harmless: 58, timeout: 0 },
      last_analysis_results: engineResults(
        {
          Certego: ['suspicious', 'suspicious'],
          Fortinet: ['suspicious', 'suspicious'],
          Quttera: ['suspicious', 'suspicious'],
          Webroot: ['suspicious', 'suspicious'],
          Lionic: ['suspicious', 'suspicious'],
        },
        20,
      ),
      reputation: -12,
      last_analysis_date: hoursAgo(19),
      asn: 112,
      as_owner: 'Documentation Range (AS112-v2)',
      network: '192.31.196.0/24',
      country: 'DE',
      continent: 'EU',
      tags: ['scanner'],
      total_votes: { harmless: 6, malicious: 9 },
    },
  },
};

const VT_IP_CLEAN = {
  data: {
    type: 'ip_address',
    id: DEMO_IOCS.ipClean,
    attributes: {
      last_analysis_stats: { malicious: 0, suspicious: 0, undetected: 32, harmless: 62, timeout: 0 },
      last_analysis_results: engineResults({}, 24),
      reputation: 4,
      last_analysis_date: hoursAgo(31),
      asn: 112,
      as_owner: 'Documentation Range (AMT)',
      network: '192.52.193.0/24',
      country: 'SE',
      continent: 'EU',
      total_votes: { harmless: 12, malicious: 0 },
    },
  },
};

const VT_DOMAIN_MALICIOUS = {
  data: {
    type: 'domain',
    id: DEMO_IOCS.domainMalicious,
    attributes: {
      last_analysis_stats: { malicious: 11, suspicious: 2, undetected: 25, harmless: 56, timeout: 0 },
      last_analysis_results: engineResults(
        {
          CRDF: ['malicious', 'malicious'],
          Fortinet: ['malicious', 'phishing'],
          'G-Data': ['malicious', 'malware'],
          Lionic: ['malicious', 'malware'],
          Sophos: ['malicious', 'malware'],
          Webroot: ['suspicious', 'suspicious'],
        },
        20,
      ),
      reputation: -38,
      last_analysis_date: hoursAgo(3),
      registrar: 'Reserved Documentation Registrar',
      creation_date: daysAgo(21),
      categories: { Sophos: 'malware repository', Forcepoint: 'suspicious content' },
      tags: ['phishing-kit'],
      total_votes: { harmless: 1, malicious: 27 },
      last_dns_records: [
        { type: 'A', value: DEMO_IOCS.ipMalicious, ttl: 300 },
        { type: 'NS', value: 'ns1.example.com', ttl: 3600 },
      ],
      popular_threat_classification: {
        suggested_threat_label: 'phishing.credential-harvest',
        popular_threat_name: [{ value: 'credential-harvest', count: 8 }],
        popular_threat_category: [{ value: 'phishing', count: 9 }],
      },
    },
  },
};

const VT_DOMAIN_CLEAN = {
  data: {
    type: 'domain',
    id: DEMO_IOCS.domainClean,
    attributes: {
      last_analysis_stats: { malicious: 0, suspicious: 0, undetected: 28, harmless: 66, timeout: 0 },
      last_analysis_results: engineResults({}, 22),
      reputation: 21,
      last_analysis_date: hoursAgo(12),
      registrar: 'Reserved Documentation Registrar',
      creation_date: daysAgo(4_100),
      categories: { Sophos: 'information technology' },
      total_votes: { harmless: 34, malicious: 0 },
      last_dns_records: [{ type: 'A', value: DEMO_IOCS.ipClean, ttl: 300 }],
    },
  },
};

const VT_URL_SUSPICIOUS = {
  data: {
    type: 'url',
    id: 'b91d9e5f4c2a48e1a3d7f6c85b204e19d8a7c3f102b45e6d9a8c7b6543210fedc',
    attributes: {
      last_analysis_stats: { malicious: 0, suspicious: 7, undetected: 30, harmless: 54, timeout: 0 },
      last_analysis_results: engineResults(
        {
          CRDF: ['suspicious', 'suspicious'],
          Fortinet: ['suspicious', 'suspicious'],
          Lionic: ['suspicious', 'suspicious'],
          Quttera: ['suspicious', 'suspicious'],
          Webroot: ['suspicious', 'suspicious'],
        },
        20,
      ),
      reputation: -21,
      last_analysis_date: hoursAgo(2),
      last_final_url: DEMO_IOCS.urlSuspicious,
      title: 'Session verification required',
      last_http_response_code: 200,
      redirection_chain: [
        'https://portal-login.example.com/session',
        DEMO_IOCS.urlSuspicious,
      ],
      categories: { Forcepoint: 'phishing and other frauds' },
      popular_threat_classification: {
        suggested_threat_label: 'phishing.fake-portal',
        popular_threat_name: [{ value: 'fake-portal', count: 5 }],
        popular_threat_category: [{ value: 'phishing', count: 6 }],
      },
    },
  },
};

const VT_FILE_MALICIOUS = {
  data: {
    type: 'file',
    id: '275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f',
    attributes: {
      last_analysis_stats: { malicious: 63, suspicious: 0, undetected: 4, harmless: 0, timeout: 0 },
      last_analysis_results: engineResults(
        {
          Avast: ['malicious', 'EICAR Test-NOT virus!!!'],
          BitDefender: ['malicious', 'EICAR-Test-File (not a virus)'],
          ESET: ['malicious', 'Eicar test file'],
          Fortinet: ['malicious', 'EICAR_TEST_FILE'],
          Kaspersky: ['malicious', 'EICAR-Test-File'],
          Microsoft: ['malicious', 'Virus:DOS/EICAR_Test_File'],
          Sophos: ['malicious', 'EICAR-AV-Test'],
        },
        6,
      ),
      reputation: -84,
      last_analysis_date: hoursAgo(1),
      md5: DEMO_IOCS.hashMalicious,
      sha1: '3395856ce81f2b7382dee72602f798b642f14140',
      sha256: '275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f',
      meaningful_name: 'eicar.com',
      names: ['eicar.com', 'eicar_test_file.txt'],
      size: 68,
      type_description: 'Text',
      type_tag: 'text',
      magic: 'ASCII text, with no line terminators',
      times_submitted: 4_211_806,
      first_submission_date: daysAgo(6_100),
      last_submission_date: hoursAgo(1),
      tags: ['eicar', 'test-file'],
      total_votes: { harmless: 191, malicious: 1_402 },
      popular_threat_classification: {
        suggested_threat_label: 'virus.eicar/test',
        popular_threat_name: [{ value: 'eicar', count: 58 }, { value: 'test', count: 21 }],
        popular_threat_category: [{ value: 'virus', count: 44 }],
      },
      sandbox_verdicts: {
        'Zenbox': {
          category: 'malicious',
          sandbox_name: 'Zenbox',
          malware_names: ['EICAR'],
          confidence: 92,
        },
        'C2AE': { category: 'malicious', sandbox_name: 'C2AE', malware_names: ['EICAR'] },
      },
    },
  },
};

/* --------------------------------------------------- VirusTotal relationships */

const VT_REL_IP_RESOLUTIONS = {
  data: [
    {
      type: 'resolution',
      id: `${DEMO_IOCS.ipMalicious}-1`,
      attributes: {
        host_name: DEMO_IOCS.domainMalicious,
        date: daysAgo(2),
        host_name_last_analysis_stats: { malicious: 11, suspicious: 2 },
        last_analysis_stats: { malicious: 11, suspicious: 2 },
      },
    },
    {
      type: 'resolution',
      id: `${DEMO_IOCS.ipMalicious}-2`,
      attributes: {
        host_name: 'update-delivery.example.com',
        date: daysAgo(5),
        last_analysis_stats: { malicious: 7, suspicious: 1 },
      },
    },
    {
      type: 'resolution',
      id: `${DEMO_IOCS.ipMalicious}-3`,
      attributes: {
        host_name: 'stats-collector.example.com',
        date: daysAgo(9),
        last_analysis_stats: { malicious: 3, suspicious: 0 },
      },
    },
  ],
  meta: { count: 3 },
};

const VT_REL_COMMUNICATING_FILES = {
  data: [
    {
      type: 'file',
      id: '4a1f0c9b7e2d5a8c3f6b9d0e1a2c4b5d6e7f8091a2b3c4d5e6f708192a3b4c5d',
      attributes: {
        meaningful_name: 'loader.bin',
        last_analysis_stats: { malicious: 48, suspicious: 2 },
      },
    },
    {
      type: 'file',
      id: '9f8e7d6c5b4a39281706f5e4d3c2b1a09876543210fedcba9876543210fedcba',
      attributes: {
        meaningful_name: 'stage2.dll',
        last_analysis_stats: { malicious: 39, suspicious: 4 },
      },
    },
  ],
  meta: { count: 2 },
};

const VT_REL_CONTACTED = {
  data: [
    {
      type: 'ip_address',
      id: DEMO_IOCS.ipMalicious,
      attributes: { last_analysis_stats: { malicious: 14, suspicious: 3 } },
    },
    {
      type: 'domain',
      id: DEMO_IOCS.domainMalicious,
      attributes: { last_analysis_stats: { malicious: 11, suspicious: 2 } },
    },
  ],
  meta: { count: 2 },
};

const VT_BEHAVIOURS = {
  data: [
    {
      type: 'file_behaviour',
      attributes: {
        mitre_attack_techniques: [
          { id: 'T1071.001', signature_description: 'Application Layer Protocol: Web Protocols' },
          { id: 'T1059.003', signature_description: 'Command and Scripting Interpreter' },
          { id: 'T1105', signature_description: 'Ingress Tool Transfer' },
        ],
      },
    },
  ],
};

/* ------------------------------------------------------------------ AbuseIPDB */

const ABUSE_BY_IP = {
  [DEMO_IOCS.ipMalicious]: {
    abuseConfidenceScore: 100,
    countryCode: 'NL',
    countryName: 'Netherlands',
    usageType: 'Data Center/Web Hosting/Transit',
    isp: 'Documentation Range (AS112)',
    domain: 'example.com',
    totalReports: 1_284,
    numDistinctUsers: 219,
    lastReportedAt: isoDaysAgo(0.15),
  },
  [DEMO_IOCS.ipSuspicious]: {
    abuseConfidenceScore: 43,
    countryCode: 'DE',
    countryName: 'Germany',
    usageType: 'Data Center/Web Hosting/Transit',
    isp: 'Documentation Range (AS112-v2)',
    domain: 'example.com',
    totalReports: 96,
    numDistinctUsers: 31,
    lastReportedAt: isoDaysAgo(2),
  },
  [DEMO_IOCS.ipClean]: {
    abuseConfidenceScore: 0,
    countryCode: 'SE',
    countryName: 'Sweden',
    usageType: 'Content Delivery Network',
    isp: 'Documentation Range (AMT)',
    domain: 'example.com',
    totalReports: 0,
    numDistinctUsers: 0,
    lastReportedAt: null,
  },
};

const ABUSE_REPORT_CATEGORIES = {
  [DEMO_IOCS.ipMalicious]: [
    { categories: [14, 18, 22], days: 0.2, comment: 'SSH brute-force attempts' },
    { categories: [4, 21], days: 0.6, comment: 'Repeated web application attacks' },
    { categories: [14], days: 1.4, comment: 'Port scan across multiple hosts' },
    { categories: [18, 22], days: 2.1, comment: 'Credential stuffing against SSH' },
    { categories: [20, 15], days: 3.5, comment: 'Exploited host serving payloads' },
  ],
  [DEMO_IOCS.ipSuspicious]: [
    { categories: [14], days: 1.8, comment: 'Port scan detected' },
    { categories: [19], days: 4.2, comment: 'Bad web bot traffic' },
  ],
};

function abuseCheckPayload(ip, maxAgeInDays) {
  const base = ABUSE_BY_IP[ip] ?? {
    abuseConfidenceScore: 0,
    countryCode: 'US',
    countryName: 'United States',
    usageType: 'Data Center/Web Hosting/Transit',
    isp: 'Unspecified',
    domain: null,
    totalReports: 0,
    numDistinctUsers: 0,
    lastReportedAt: null,
  };
  return {
    data: {
      ipAddress: ip,
      isPublic: true,
      ipVersion: 4,
      isWhitelisted: false,
      countryCode: base.countryCode,
      countryName: base.countryName,
      usageType: base.usageType,
      isp: base.isp,
      domain: base.domain,
      hostnames: [],
      isTor: false,
      totalReports: base.totalReports,
      numDistinctUsers: base.numDistinctUsers,
      lastReportedAt: base.lastReportedAt,
      abuseConfidenceScore: base.abuseConfidenceScore,
      maxAgeInDays: Number(maxAgeInDays) || 30,
    },
  };
}

function abuseReportsPayload(ip) {
  const rows = ABUSE_REPORT_CATEGORIES[ip] ?? [];
  return {
    data: {
      total: rows.length ? (ABUSE_BY_IP[ip]?.totalReports ?? rows.length) : 0,
      page: 1,
      count: rows.length,
      perPage: 100,
      nextPageUrl: null,
      previousPageUrl: null,
      results: rows.map((row, index) => ({
        reportedAt: isoDaysAgo(row.days),
        comment: row.comment,
        categories: row.categories,
        reporterId: 10_000 + index,
        reporterCountryCode: 'DE',
        reporterCountryName: 'Germany',
      })),
    },
  };
}

/* ----------------------------------------------------------------------- USOM */

const USOM_ROWS = {
  [DEMO_IOCS.ipMalicious]: {
    id: 894_213,
    url: DEMO_IOCS.ipMalicious,
    type: 'ip',
    desc: 'Command and control server distributing botnet payloads.',
    source: 'USOM',
    date: isoDaysAgo(1).slice(0, 10),
    criticality_level: 2,
    connectiontype: 'ip',
  },
  [DEMO_IOCS.domainMalicious]: {
    id: 894_301,
    url: DEMO_IOCS.domainMalicious,
    type: 'domain',
    desc: 'Credential harvesting page impersonating a software update service.',
    source: 'USOM',
    date: isoDaysAgo(2).slice(0, 10),
    criticality_level: 3,
    connectiontype: 'domain',
  },
  [DEMO_IOCS.urlSuspicious]: {
    id: 894_356,
    url: DEMO_IOCS.urlSuspicious,
    type: 'url',
    desc: 'Fake session verification portal used in phishing campaigns.',
    source: 'USOM',
    date: isoDaysAgo(1).slice(0, 10),
    criticality_level: 5,
    connectiontype: 'url',
  },
};

function usomIndexPayload(query) {
  const row = USOM_ROWS[String(query ?? '').trim()];
  const models = row ? [row] : [];
  return { models, totalCount: models.length, page: 0, pageCount: models.length ? 1 : 0 };
}

/* --------------------------------------------------------------- VT dispatch */

const VT_IP_MAP = {
  [DEMO_IOCS.ipMalicious]: VT_IP_MALICIOUS,
  [DEMO_IOCS.ipSuspicious]: VT_IP_SUSPICIOUS,
  [DEMO_IOCS.ipClean]: VT_IP_CLEAN,
};

const VT_DOMAIN_MAP = {
  [DEMO_IOCS.domainMalicious]: VT_DOMAIN_MALICIOUS,
  [DEMO_IOCS.domainClean]: VT_DOMAIN_CLEAN,
};

/** Unknown indicators still get a well-formed clean object so the UI never shows an error. */
function vtFallback(type, id) {
  return {
    data: {
      type,
      id,
      attributes: {
        last_analysis_stats: { malicious: 0, suspicious: 0, undetected: 30, harmless: 60, timeout: 0 },
        last_analysis_results: engineResults({}, 20),
        reputation: 0,
        last_analysis_date: hoursAgo(8),
      },
    },
  };
}

export const VT_USER_ME = {
  data: {
    type: 'user',
    id: DEMO_VT_HANDLE,
    attributes: {
      first_name: 'SkuldSight',
      last_name: 'Demo',
      username: DEMO_VT_HANDLE,
      quotas: {
        api_requests_daily: { user: { used: 137, allowed: 500 } },
        api_requests_monthly: { user: { used: 2_480, allowed: 15_500 } },
      },
    },
  },
};

export const VT_OVERALL_QUOTAS = {
  data: {
    api_requests_daily: { user: { used: 137, allowed: 500 } },
    api_requests_monthly: { user: { used: 2_480, allowed: 15_500 } },
  },
};

export const MOCK = {
  vtIp: (ip) => VT_IP_MAP[ip] ?? vtFallback('ip_address', ip),
  vtDomain: (domain) => VT_DOMAIN_MAP[domain] ?? vtFallback('domain', domain),
  vtFile: () => VT_FILE_MALICIOUS,
  vtUrl: () => VT_URL_SUSPICIOUS,
  vtRelation: (relationship) => {
    if (relationship === 'resolutions') return VT_REL_IP_RESOLUTIONS;
    if (relationship === 'communicating_files') return VT_REL_COMMUNICATING_FILES;
    if (relationship === 'behaviours') return VT_BEHAVIOURS;
    return VT_REL_CONTACTED;
  },
  abuseCheck: abuseCheckPayload,
  abuseReports: abuseReportsPayload,
  usomIndex: usomIndexPayload,
};
