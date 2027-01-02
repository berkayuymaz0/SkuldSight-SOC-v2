// Options → SW SET_INTEGRATION_SETTINGS (serialized RMW; multi-tab safe).

import { sendMessage } from '@/messaging/protocol';
import type { IntegrationRateLimitConfig } from '@/shared/rate-limits';

import { readEnabledFromForm } from './enabled';
import { readRateLimitsForIntegration } from '../settings/rate-limits';

/** Persist one peer's rate limit + enable (+ optional extras) via background. */
export async function saveIntegrationSettingsViaSw(
  integrationId: string,
  extras?: Record<string, unknown>,
): Promise<void> {
  const rateLimit: IntegrationRateLimitConfig = readRateLimitsForIntegration(integrationId);
  const enabled = readEnabledFromForm(integrationId);
  await sendMessage('SET_INTEGRATION_SETTINGS', {
    integrationId,
    rateLimit,
    enabled,
    ...(extras && Object.keys(extras).length > 0 ? { extras } : {}),
  });
}
