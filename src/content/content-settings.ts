/** Background'dan gelen content script ayar alanları (Zod'suz minimal tip). */
export interface ContentSettings {
  vtUiLang?: string;
  vtDomainBadgeBlacklist?: string;
  vtPopupTheme?: string;
  vtContentIocBadges?: boolean;
  vtCopySummaryFields?: unknown;
}
