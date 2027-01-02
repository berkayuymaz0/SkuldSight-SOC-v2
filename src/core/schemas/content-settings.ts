// İçerik scripti ve popup'ın paylaştığı kullanıcı ayarlarının Zod şeması.

import { z } from 'zod';

export const contentIocKindsSchema = z
  .object({
    ip: z.boolean(),
    domain: z.boolean(),
    url: z.boolean(),
    file: z.boolean(),
    cve: z.boolean(),
  })
  .partial()
  .optional();

/**
 * Wire/storage may carry unnormalized prefs (string scale, unknown enum).
 * Content apply path normalizes via page-ioc prefs helpers — keep Zod soft.
 */
export const contentSettingsSchema = z.object({
  vtUiLang: z.string().optional(),
  vtDomainBadgeBlacklist: z.string().optional(),
  vtDomainBadgeWhitelist: z.string().optional(),
  vtContentIocListMode: z.string().optional(),
  vtPopupTheme: z.string().optional(),
  vtContentIocBadges: z.boolean().optional(),
  vtContentIocKinds: contentIocKindsSchema,
  vtVulnPrefs: z.object({ enabled: z.boolean() }).partial().optional(),
  vtContentIocDensity: z.string().optional(),
  vtContentIocChip: z.string().optional(),
  // Prefer number; accept string/out-of-range — normalizeContentPanelScale clamps.
  vtContentPanelScale: z.union([z.number(), z.string()]).optional(),
  vtCopySummaryFields: z.unknown().optional(),
  vtCopySummaryConfig: z.unknown().optional(),
});

export type ContentSettings = z.infer<typeof contentSettingsSchema>;
export type ContentIocListMode = 'blacklist' | 'whitelist';

/** Content script broadcast mesajı (G4) — messaging/content ortak. */
export const CONTENT_SETTINGS_UPDATED_TYPE = 'CONTENT_SETTINGS_UPDATED' as const;

export const contentSettingsUpdatedMessageSchema = z.object({
  type: z.literal(CONTENT_SETTINGS_UPDATED_TYPE),
  settings: contentSettingsSchema,
});

export type ContentSettingsUpdatedMessage = z.infer<typeof contentSettingsUpdatedMessageSchema>;
