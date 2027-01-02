export {
  isUsablePageRule,
  normalizeContentIocListMode,
  pageMatchesRules,
  parsePageListRules,
  serializePageListRules,
  shouldBlockOnPageIoc,
  splitPageRules,
  type ContentIocListMode,
  type PageLocationParts,
} from './gate';

export {
  DEFAULT_CONTENT_IOC_KINDS,
  isContentIocKindEnabled,
  normalizeContentIocChipMode,
  normalizeContentIocDensity,
  normalizeContentIocKinds,
  type ContentIocChipMode,
  type ContentIocDensity,
  type ContentIocKinds,
} from './prefs';

export { isSiteExcluded, siteRuleFor, withSiteExcluded } from './site-exclusion';

export { collectIocRanges, textMayContainIoc } from './extract';

/** Content scripts reach core/ioc only through this module. */
export { defangIoc } from '@/core/ioc/defang';
export { registrableDomain } from '@/core/ioc/validate/domain';
