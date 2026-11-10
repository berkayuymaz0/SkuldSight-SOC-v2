// Options — URLScan.io panel helpers (HTML: #panel-integration-urlscan).

export const URLSCAN_OPTIONS_ID = 'urlscan' as const;

export function urlscanEnabledInputId(): string {
  return `integration-enabled-${URLSCAN_OPTIONS_ID}`;
}
