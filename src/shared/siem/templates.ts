// SIEM sorgu şablonları: beş platform × dört IoC türü. Alanlar platformların yaygın şemalarıdır.
// Aynı kurucular tek göstergeyi (yer tutucuyla) ve toplu listeyi (kaçırılmış değerlerle) yazar.

export const SIEM_PLATFORMS = ['kql', 'sentinel', 'spl', 'sigma', 'aql'] as const;
export type SiemPlatform = (typeof SIEM_PLATFORMS)[number];

export const SIEM_KINDS = ['ip', 'domain', 'url', 'file'] as const;
export type SiemKind = (typeof SIEM_KINDS)[number];

/** Product names, the same in every language. */
export const SIEM_PLATFORM_LABELS: Record<SiemPlatform, string> = {
  kql: 'Defender KQL',
  sentinel: 'Sentinel KQL',
  spl: 'Splunk SPL',
  sigma: 'Sigma',
  aql: 'QRadar AQL',
};

export type SiemTemplates = Record<SiemPlatform, Record<SiemKind, string>>;
/** Only the templates the user changed. */
export type SiemTemplateOverrides = Partial<Record<SiemPlatform, Partial<Record<SiemKind, string>>>>;

/** Values ready to stand inside the platform's quotes. */
export interface SiemValues {
  iocs: readonly string[];
  /** Host names of URLs. */
  hosts: readonly string[];
  /** Hashes by algorithm; logs keep each one in a field of its own. */
  hashes: ReadonlyArray<{ field: string; values: readonly string[] }>;
  /** Used in rule titles. */
  subject: string;
}

const quoted = (values: readonly string[], quote: string): string =>
  values.map((value) => `${quote}${value}${quote}`).join(', ');

// ---- KQL (Defender, Sentinel)

const kqlIn = (values: readonly string[]): string => `in (${quoted(values, '"')})`;
const kqlHas = (values: readonly string[]): string =>
  values.length === 1 ? `has "${values[0]}"` : `has_any (${quoted(values, '"')})`;
const kqlHash = ({ hashes }: SiemValues): string =>
  hashes
    .map(({ field, values }) =>
      values.length === 1 ? `${field} =~ "${values[0]}"` : `${field} in~ (${quoted(values, '"')})`)
    .join(' or ');
/** Dual-stack devices log IPv4 peers as IPv4-mapped IPv6 (RemoteIPType FourToSixMapping). */
const withMapped = (ips: readonly string[]): string[] =>
  ips.flatMap((ip) => (ip.includes(':') ? [ip] : [ip, `::ffff:${ip}`]));
/** `RemoteUrl` often holds the host name only: the full address marks rows instead of filtering them. */
const kqlFullUrl = (column: string, urls: readonly string[]): string =>
  urls.length === 1 ? `${column} contains "${urls[0]}"` : `${column} ${kqlHas(urls)}`;

const NETWORK_COLUMNS = 'RemoteIP, RemotePort, RemoteUrl, InitiatingProcessFileName, InitiatingProcessAccountName';

const defender = (source: string, lines: readonly string[], columns: string, first = ''): string =>
  [
    source,
    '| where Timestamp > ago({{days}}d)',
    ...lines.map((line) => `| ${line}`),
    `| project Timestamp, ${first ? `${first}, ` : ''}DeviceName, ActionType, ${columns}`,
    `| order by ${first ? `${first} desc, ` : ''}Timestamp desc`,
  ].join('\n');

/** One leg of the union; a workspace without the table just loses that leg. */
const leg = (table: string, condition: string, device: string, user: string, detail: string, extra = ''): string =>
  `    (${table} | where TimeGenerated > ago({{days}}d) | where ${condition}
        | project TimeGenerated, Source = "${table}", Device = ${device}, User = ${user}, Detail = ${detail}${extra})`;

const sentinel = (legs: readonly string[], order = 'TimeGenerated desc'): string =>
  `union isfuzzy=true\n${legs.join(',\n')}\n| order by ${order}`;

const DEVICE = ['DeviceName', 'InitiatingProcessAccountName'] as const;
const FIREWALL = 'strcat(DeviceVendor, " ", DeviceAction, " ", SourceIP, " > ", DestinationIP, " ", RequestURL)';

const kqlQueries: Record<SiemKind, (v: SiemValues) => string> = {
  ip: ({ iocs }) => defender('DeviceNetworkEvents', [`where RemoteIP ${kqlIn(withMapped(iocs))}`], NETWORK_COLUMNS),
  domain: ({ iocs }) => defender('DeviceNetworkEvents', [`where RemoteUrl ${kqlHas(iocs)}`], NETWORK_COLUMNS),
  url: ({ iocs, hosts }) =>
    defender(
      'DeviceNetworkEvents',
      [`where RemoteUrl ${kqlHas(hosts)}`, `extend FullUrlMatch = ${kqlFullUrl('RemoteUrl', iocs)}`],
      NETWORK_COLUMNS,
      'FullUrlMatch',
    ),
  file: (v) =>
    defender(
      'union DeviceFileEvents, DeviceProcessEvents',
      [`where ${kqlHash(v)}`],
      `FileName, FolderPath, ${v.hashes.map(({ field }) => field).join(', ')}, InitiatingProcessFileName, InitiatingProcessAccountName`,
    ),
};

const sentinelQueries: Record<SiemKind, (v: SiemValues) => string> = {
  ip: ({ iocs }) => {
    const signIn = [`IPAddress ${kqlIn(iocs)}`, '""', 'UserPrincipalName', 'AppDisplayName'] as const;
    return sentinel([
      leg('DeviceNetworkEvents', `RemoteIP ${kqlIn(withMapped(iocs))}`, ...DEVICE, 'strcat(ActionType, " ", RemoteUrl)'),
      leg('CommonSecurityLog', `SourceIP ${kqlIn(iocs)} or DestinationIP ${kqlIn(iocs)}`, 'Computer', 'SourceUserName', FIREWALL),
      leg('SigninLogs', ...signIn),
      leg('AADNonInteractiveUserSignInLogs', ...signIn),
    ]);
  },
  domain: ({ iocs }) =>
    sentinel([
      leg('DeviceNetworkEvents', `RemoteUrl ${kqlHas(iocs)}`, ...DEVICE, 'strcat(ActionType, " ", RemoteUrl)'),
      leg('DnsEvents', `Name ${kqlHas(iocs)}`, 'ClientIP', '""', 'Name'),
      leg('CommonSecurityLog', `DestinationHostName ${kqlHas(iocs)} or RequestURL ${kqlHas(iocs)}`, 'Computer', 'SourceUserName', FIREWALL),
    ]),
  url: ({ iocs, hosts }) => {
    const full = (column: string) => `, FullUrlMatch = ${kqlFullUrl(column, iocs)}`;
    return sentinel(
      [
        leg('DeviceNetworkEvents', `RemoteUrl ${kqlHas(hosts)}`, ...DEVICE, 'strcat(ActionType, " ", RemoteUrl)', full('RemoteUrl')),
        leg('CommonSecurityLog', `RequestURL ${kqlHas(hosts)}`, 'Computer', 'SourceUserName', FIREWALL, full('RequestURL')),
        leg('UrlClickEvents', `Url ${kqlHas(hosts)}`, '""', 'AccountUpn', 'strcat(ActionType, " ", Url)', full('Url')),
      ],
      'FullUrlMatch desc, TimeGenerated desc',
    );
  },
  file: (v) => {
    const file = [kqlHash(v), ...DEVICE, 'strcat(ActionType, " ", FolderPath)'] as const;
    const hashes = v.hashes.flatMap(({ values }) => values);
    return sentinel([
      leg('DeviceFileEvents', ...file),
      leg('DeviceProcessEvents', ...file),
      leg('CommonSecurityLog', `FileHash in~ (${quoted(hashes, '"')})`, 'Computer', 'SourceUserName', FIREWALL),
    ]);
  },
};

// ---- Splunk

const splIs = (field: string, values: readonly string[]): string =>
  values.length === 1 ? `${field}="${values[0]}"` : `${field} IN (${quoted(values, '"')})`;
const splAny = (fields: readonly string[], values: readonly string[]): string =>
  fields.map((field) => splIs(field, values)).join(' OR ');

const spl = (condition: string, extra = ''): string =>
  `index=* earliest=-{{days}}d (${condition})
| stats count min(_time) as first_seen max(_time) as last_seen${extra} by index, sourcetype, host
| convert ctime(first_seen) ctime(last_seen)`;

const splQueries: Record<SiemKind, (v: SiemValues) => string> = {
  ip: ({ iocs }) => spl(splAny(['src', 'src_ip', 'dest', 'dest_ip'], iocs)),
  domain: ({ iocs }) =>
    spl([
      splAny(['query', 'url_domain', 'dest'], iocs.flatMap((ioc) => [ioc, `*.${ioc}`])),
      splIs('url', iocs.map((ioc) => `*://${ioc}*`)),
    ].join(' OR ')),
  // The scanned address may come without its query string, so URLs match from the start.
  url: ({ iocs, hosts }) =>
    spl(`${splIs('url', iocs.map((ioc) => `${ioc}*`))} OR ${splAny(['url_domain', 'query', 'dest'], hosts)}`, ' values(url) as url'),
  file: ({ hashes }) =>
    spl(splAny(['file_hash', 'process_hash'], hashes.flatMap(({ values }) => values.map((value) => `*${value}*`)))),
};

// ---- Sigma

/** `field: 'x'`, or the same field with a YAML list. */
const sigmaIs = (field: string, values: readonly string[], indent: string): string =>
  values.length === 1
    ? `${field}: '${values[0]}'`
    : `${field}:\n${values.map((value) => `${indent}- '${value}'`).join('\n')}`;
/** Fields of one map all have to match; entries of a list are alternatives. */
const sigmaAny = (fields: ReadonlyArray<[string, readonly string[]]>): string =>
  fields.map(([field, values]) => `- ${sigmaIs(field, values, '              ')}`).join('\n        ');

const sigma = (title: string, logsource: string, selection: string): string =>
  `title: '${title}'
id: {{uuid}}
status: experimental
description: 'Created with SkuldSight SOC'
date: {{date}}
logsource:
    ${logsource}
detection:
    selection:
        ${selection}
    condition: selection
falsepositives:
    - Unknown
level: medium`;

const sigmaQueries: Record<SiemKind, (v: SiemValues) => string> = {
  ip: ({ iocs, subject }) =>
    sigma(
      `Network connection to ${subject}`,
      'category: network_connection\n    product: windows',
      sigmaIs('DestinationIp', iocs, '            '),
    ),
  domain: ({ iocs, subject }) =>
    sigma(
      `DNS query for ${subject}`,
      'category: dns_query\n    product: windows',
      sigmaAny([['QueryName', iocs], ['QueryName|endswith', iocs.map((ioc) => `.${ioc}`)]]),
    ),
  url: ({ iocs, hosts }) =>
    sigma('Request to a reported URL', 'category: proxy', sigmaAny([['c-uri|startswith', iocs], ['cs-host', hosts]])),
  file: ({ hashes, subject }) =>
    sigma(
      `Process with hash ${subject}`,
      'category: process_creation\n    product: windows',
      sigmaIs('Hashes|contains', hashes.flatMap(({ field, values }) => values.map((value) => `${field}=${value}`)), '            '),
    ),
};

// ---- QRadar

const aqlIs = (field: string, values: readonly string[]): string =>
  values.length === 1 ? `${field} = '${values[0]}'` : `${field} IN (${quoted(values, "'")})`;
const aqlLike = (field: string, patterns: readonly string[]): string =>
  patterns.map((pattern) => `${field} ILIKE '${pattern}'`).join(' OR ');

const aql = (condition: string): string =>
  `SELECT DATEFORMAT(starttime, 'yyyy-MM-dd HH:mm:ss') AS "Time", sourceip, destinationip, username, LOGSOURCENAME(logsourceid) AS "Log source", QIDNAME(qid) AS "Event"
FROM events
WHERE ${condition}
ORDER BY starttime DESC
LIMIT 1000
LAST {{days}} DAYS`;

const aqlQueries: Record<SiemKind, (v: SiemValues) => string> = {
  // QRadar keeps IPv6 addresses in fields of their own.
  ip: ({ iocs }) =>
    aql(
      ([['ip', iocs.filter((ip) => !ip.includes(':'))], ['v6', iocs.filter((ip) => ip.includes(':'))]] as const)
        .filter(([, ips]) => ips.length)
        .map(([suffix, ips]) => `${aqlIs(`source${suffix}`, ips)} OR ${aqlIs(`destination${suffix}`, ips)}`)
        .join(' OR '),
    ),
  domain: ({ iocs }) => aql(aqlLike('UTF8(payload)', iocs.map((ioc) => `%${ioc}%`))),
  // `%` and `_` inside the address also match themselves, so they need no escaping.
  url: ({ iocs, hosts }) =>
    aql(`${aqlLike('"URL"', iocs.map((ioc) => `${ioc}%`))} OR ${aqlLike('UTF8(payload)', hosts.map((host) => `%${host}%`))}`),
  file: ({ hashes }) => aql(hashes.map(({ field, values }) => aqlIs(`LOWER("${field} Hash")`, values)).join(' OR ')),
};

const QUERIES: Record<SiemPlatform, Record<SiemKind, (v: SiemValues) => string>> = {
  kql: kqlQueries,
  sentinel: sentinelQueries,
  spl: splQueries,
  sigma: sigmaQueries,
  aql: aqlQueries,
};

/** A query with `{{days}}`, `{{date}}` and `{{uuid}}` still to be filled in. */
export function buildSiemQuery(platform: SiemPlatform, kind: SiemKind, values: SiemValues): string {
  return QUERIES[platform][kind](values);
}

const PLACEHOLDERS: SiemValues = {
  iocs: ['{{ioc}}'],
  hosts: ['{{host}}'],
  hashes: [{ field: '{{hashField}}', values: ['{{ioc}}'] }],
  subject: '{{ioc}}',
};

export const DEFAULT_SIEM_TEMPLATES = Object.fromEntries(
  SIEM_PLATFORMS.map((platform) => [
    platform,
    Object.fromEntries(SIEM_KINDS.map((kind) => [kind, buildSiemQuery(platform, kind, PLACEHOLDERS)])),
  ]),
) as SiemTemplates;

/** QRadar has no built-in URL or hash field: the property names differ between organisations. */
export function needsFieldCheck(platform: SiemPlatform, kind: SiemKind): boolean {
  return platform === 'aql' && (kind === 'url' || kind === 'file');
}
