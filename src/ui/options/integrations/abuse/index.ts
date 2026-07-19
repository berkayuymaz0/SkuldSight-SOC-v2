// Options — AbuseIPDB panel helpers (HTML: #panel-integration-abuse).

export const ABUSE_OPTIONS_ID = 'abuse' as const;

export function abuseEnabledInputId(): string {
  return `integration-enabled-${ABUSE_OPTIONS_ID}`;
}
