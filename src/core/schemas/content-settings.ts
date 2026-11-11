// İçerik scripti ve popup'ın paylaştığı kullanıcı ayarlarının Zod şeması.

import { z } from 'zod';

import {
  CONTENT_PANEL_SCALE_MAX,
  CONTENT_PANEL_SCALE_MIN,
} from '@/shared/content-panel-scale';

export const contentIocKindsSchema = z
  .object({
    ip: z.boolean(),
    domain: z.boolean(),
    url: z.boolean(),
    file: z.boolean(),
  })
  .partial()
  .optional();

export const contentSettingsSchema = z.object({
  vtUiLang: z.string().optional(),
  vtDomainBadgeBlacklist: z.string().optional(),
  vtDomainBadgeWhitelist: z.string().optional(),
  vtContentIocListMode: z.enum(['blacklist', 'whitelist']).optional(),
  vtPopupTheme: z.string().optional(),
  vtContentIocBadges: z.boolean().optional(),
  vtContentIocKinds: contentIocKindsSchema,
  vtContentIocDensity: z.enum(['subtle', 'normal', 'strong']).optional(),
  vtContentIocChip: z.enum(['hover', 'off']).optional(),
  vtContentPanelScale: z
    .number()
    .finite()
    .min(CONTENT_PANEL_SCALE_MIN)
    .max(CONTENT_PANEL_SCALE_MAX)
    .optional(),
  vtCopySummaryFields: z.unknown().optional(),
  vtCopySummaryConfig: z.unknown().optional(),
});

export type ContentSettings = z.infer<typeof contentSettingsSchema>;
export type ContentIocListMode = NonNullable<ContentSettings['vtContentIocListMode']>;

/** Content script broadcast mesajı (G4) — messaging/content ortak. */
export const CONTENT_SETTINGS_UPDATED_TYPE = 'CONTENT_SETTINGS_UPDATED' as const;

export const contentSettingsUpdatedMessageSchema = z.object({
  type: z.literal(CONTENT_SETTINGS_UPDATED_TYPE),
  settings: contentSettingsSchema,
});

export type ContentSettingsUpdatedMessage = z.infer<typeof contentSettingsUpdatedMessageSchema>;
