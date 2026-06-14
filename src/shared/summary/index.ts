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

export { applyI18n } from './templates';

export { buildSummaryLine } from './build-line';
