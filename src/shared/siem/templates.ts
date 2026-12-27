// SIEM sorgu şablonları: beş platform × dört IoC türü. Alanlar platformların yaygın şemalarıdır.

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

const kql = (time: string, source: string, condition: string, columns: string): string =>
  `${source}
| where ${time} > ago(7d)
| where ${condition}
| project ${time}, DeviceName, ActionType, ${columns}
| order by ${time} desc`;

const spl = (condition: string): string =>
  `index=* earliest=-7d (${condition})
| stats count min(_time) as first_seen max(_time) as last_seen by index, sourcetype, host
| convert ctime(first_seen) ctime(last_seen)`;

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

const aql = (condition: string): string =>
  `SELECT DATEFORMAT(starttime, 'yyyy-MM-dd HH:mm:ss') AS "Time", sourceip, destinationip, username, LOGSOURCENAME(logsourceid) AS "Log source", QIDNAME(qid) AS "Event"
FROM events
WHERE ${condition}
ORDER BY starttime DESC
LIMIT 1000
LAST 7 DAYS`;

const NETWORK_COLUMNS = 'RemoteIP, RemotePort, RemoteUrl, InitiatingProcessFileName, InitiatingProcessAccountName';

/** The same Defender tables in both products; only the name of the time column differs. */
const kqlTemplates = (time: string): Record<SiemKind, string> => ({
  ip: kql(time, 'DeviceNetworkEvents', 'RemoteIP == "{{ioc}}"', NETWORK_COLUMNS),
  domain: kql(time, 'DeviceNetworkEvents', 'RemoteUrl has "{{ioc}}"', NETWORK_COLUMNS),
  // RemoteUrl often holds the host name only, so the full address marks rows instead of filtering them.
  url: `DeviceNetworkEvents
| where ${time} > ago(7d)
| where RemoteUrl has "{{host}}"
| extend FullUrlMatch = RemoteUrl contains "{{ioc}}"
| project ${time}, FullUrlMatch, DeviceName, ActionType, ${NETWORK_COLUMNS}
| order by FullUrlMatch desc, ${time} desc`,
  file: kql(
    time,
    'union DeviceFileEvents, DeviceProcessEvents',
    '{{hashField}} =~ "{{ioc}}"',
    'FileName, FolderPath, {{hashField}}, InitiatingProcessFileName, InitiatingProcessAccountName',
  ),
});

export const DEFAULT_SIEM_TEMPLATES: SiemTemplates = {
  kql: kqlTemplates('Timestamp'),
  sentinel: kqlTemplates('TimeGenerated'),
  spl: {
    ip: spl('src="{{ioc}}" OR src_ip="{{ioc}}" OR dest="{{ioc}}" OR dest_ip="{{ioc}}"'),
    domain: spl('query="{{ioc}}" OR query="*.{{ioc}}" OR url_domain="{{ioc}}" OR dest="{{ioc}}"'),
    // The scanned address may come without its query string, so URLs match from the start.
    url: spl('url="{{ioc}}*"'),
    file: spl('file_hash="*{{ioc}}*" OR process_hash="*{{ioc}}*"'),
  },
  sigma: {
    ip: sigma(
      'Network connection to {{ioc}}',
      'category: network_connection\n    product: windows',
      "DestinationIp: '{{ioc}}'",
    ),
    domain: sigma(
      'DNS query for {{ioc}}',
      'category: dns_query\n    product: windows',
      "- QueryName: '{{ioc}}'\n        - QueryName|endswith: '.{{ioc}}'",
    ),
    url: sigma('Request to a reported URL', 'category: proxy', "c-uri|startswith: '{{ioc}}'"),
    file: sigma(
      'Process with hash {{ioc}}',
      'category: process_creation\n    product: windows',
      "Hashes|contains: '{{hashField}}={{ioc}}'",
    ),
  },
  aql: {
    ip: aql("sourceip = '{{ioc}}' OR destinationip = '{{ioc}}'"),
    domain: aql("UTF8(payload) ILIKE '%{{ioc}}%'"),
    // `%` and `_` inside the address also match themselves, so they need no escaping.
    url: aql("\"URL\" ILIKE '{{ioc}}%'"),
    file: aql("LOWER(\"{{hashField}} Hash\") = '{{ioc}}'"),
  },
};

/** QRadar has no built-in URL or hash field: the property names differ between organisations. */
export function needsFieldCheck(platform: SiemPlatform, kind: SiemKind): boolean {
  return platform === 'aql' && (kind === 'url' || kind === 'file');
}
