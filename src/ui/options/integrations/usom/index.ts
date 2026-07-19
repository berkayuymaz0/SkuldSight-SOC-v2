// Options — USOM panel helpers (HTML: #panel-integration-usom).

export const USOM_OPTIONS_ID = 'usom' as const;

export function usomEnabledInputId(): string {
  return `integration-enabled-${USOM_OPTIONS_ID}`;
}
