// Options — VirusTotal panel helpers (HTML: #panel-integration-vt).

export const VT_OPTIONS_ID = 'vt' as const;

export function vtEnabledInputId(): string {
  return `integration-enabled-${VT_OPTIONS_ID}`;
}
