// Shared Options save for rate-limit + enable forms (vt/abuse/urlscan/usom).
// Delegates to SW SET_INTEGRATION_SETTINGS (serialized RMW; multi-tab safe).

import type { IntegrationId } from '@/shared/rate-limits';

import { saveIntegrationSettingsViaSw } from '../integrations/save-integration-settings';

export type SaveIntegrationFormOptions = {
  /** Extra storage keys persisted with rate limits + enabled flag. */
  extra?: Record<string, unknown>;
  /** Run after a successful SW save (e.g. setup checklist refresh). */
  afterWrite?: () => void | Promise<void>;
};

/**
 * Prefer this from mount-bindings for the classic peer forms.
 * Uses `saveIntegrationSettingsViaSw` rather than local `saveIntegrationRateLimits`
 * so rate + enable (+ extras) stay one SW-owned RMW.
 */
export async function saveIntegrationForm(
  id: IntegrationId,
  options: SaveIntegrationFormOptions = {},
): Promise<void> {
  await saveIntegrationSettingsViaSw(id, options.extra);
  await options.afterWrite?.();
}
