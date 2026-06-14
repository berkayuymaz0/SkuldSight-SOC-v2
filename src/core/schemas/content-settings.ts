// İçerik scripti ve popup'ın paylaştığı kullanıcı ayarlarının Zod şeması.

import { z } from 'zod';

export const contentSettingsSchema = z.object({
  vtUiLang: z.string().optional(),
  vtDomainBadgeBlacklist: z.string().optional(),
  vtPopupTheme: z.string().optional(),
  vtContentIocBadges: z.boolean().optional(),
  vtCopySummaryFields: z.unknown().optional(),
});

export type ContentSettings = z.infer<typeof contentSettingsSchema>;
