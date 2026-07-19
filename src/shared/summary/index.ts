// Tarama sonuçlarından kopyalanabilir özet metni üretme ve popup/panel i18n güncellemesi.

export {
  SUMMARY_DETAIL_ORDER,
  formatReputationSummary,
  resolveSignatureState,
  signatureStatusI18nKey,
  formatSignatureDetailValue,
} from './fields';
export type {
  SignatureState,
  TranslateFn,
  ApplyI18nOptions,
  SignatureInfo,
  SummaryDetailRow,
  SummaryPayload,
} from './fields';

export { applyI18n } from './dom-i18n';

export { buildSummaryLine, renderCopySummary, listAllSummarySections } from './render';
export { buildSummaryFacts } from './facts';
export {
  buildDefaultCopySummaryConfig,
  buildDefaultProfileFlags,
  isSectionEnabled,
  sectionAppliesToKind,
} from './profiles';
export { normalizeCopySummaryConfig, migrateCopySummaryFieldsToConfig, resolveCopySummaryConfigFromStorage } from './config';
export { ensureSummaryContributorsRegistered } from './contributors/register-all';
export {
  registerSummaryContributor,
  getRegisteredSummaryContributors,
} from './contributors/registry';
export { CORE_SUMMARY_SECTIONS } from './sections-core';
export type {
  CopySummaryConfig,
  CopySummaryProfileId,
  SummaryFactBag,
  SummarySectionDef,
  SummarySectionGroup,
  PeerFactSlice,
  SummaryPayloadLike,
} from './types';
