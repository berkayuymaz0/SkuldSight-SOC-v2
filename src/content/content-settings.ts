/** Background'dan gelen content script ayar alanları (Zod'suz minimal tip). */
export interface ContentSettings {
  vtUiLang?: string;
  vtDomainBadgeBlacklist?: string;
  vtDomainBadgeWhitelist?: string;
  vtContentIocListMode?: 'blacklist' | 'whitelist';
  vtPopupTheme?: string;
  vtContentIocBadges?: boolean;
  vtContentIocKinds?: {
    ip?: boolean;
    domain?: boolean;
    url?: boolean;
    file?: boolean;
    cve?: boolean;
  };
  /** Only whether Heimdal was started: CVEs are marked then. */
  vtVulnPrefs?: { enabled?: boolean };
  vtContentIocDensity?: 'subtle' | 'normal' | 'strong';
  vtContentIocChip?: 'hover' | 'off';
  vtContentPanelScale?: number;
  vtCopySummaryFields?: unknown;
  vtCopySummaryConfig?: unknown;
}
