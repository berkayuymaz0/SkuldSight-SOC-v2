// Canonical wire errorKey set — production producers + UI resolve path.
// Keep in sync with `messages/en.ts` + `messages/tr.ts` (coverage test enforces).

import type { MessageKey } from './messages';

/** All `error*` MessageKeys that may appear on scan/peer wires. */
export const ERROR_MESSAGE_KEYS = [
  'errorAbusechNoKey',
  'errorAbusechKeyExpired',
  'errorAbusechUnauthorized',
  'errorAbusechRateLimit',
  'errorAbusechUnavailable',
  'errorAbusechInvalidIoc',
  'errorAbusechMalformed',
  'errorAbuseGeneric',
  'errorAbuseKeyExpired',
  'errorAbuseRateLimit',
  'errorAbuseUnauthorized',
  'errorBatchDisconnected',
  'errorBatchFailed',
  'errorBatchFileTooLarge',
  'errorBatchLineTooLong',
  'errorBatchTooManyLines',
  'errorContentScanRateLimit',
  'errorEmptyIoc',
  'errorExtension',
  'errorInvalidScanMessage',
  'errorNoKey',
  'errorNoProvider',
  'errorNoResponse',
  'errorPeerTimeout',
  'errorPortDisconnected',
  'errorPrivateIp',
  'errorRateLimited',
  'errorScanFailed',
  'errorScanTimeout',
  'errorUsomGeneric',
  'errorUsomRateLimit',
  'errorUsomUnauthorized',
  'errorUrlscanGeneric',
  'errorUrlscanInvalidIoc',
  'errorUrlscanInvalidKey',
  'errorUrlscanRequestRejected',
  'errorUrlscanDns',
  'errorUrlscanTargetTls',
  'errorUrlscanTargetTimeout',
  'errorUrlscanTargetConnection',
  'errorUrlscanForbidden',
  'errorUrlscanKeyExpired',
  'errorUrlscanMalformed',
  'errorUrlscanNoKey',
  'errorUrlscanRateLimit',
  'errorUrlscanScanExpired',
  'errorUrlscanScreenshotInvalid',
  'errorUrlscanScreenshotTooLarge',
  'errorUrlscanScreenshotUnavailable',
  'errorUrlscanUnauthorized',
  'errorUrlscanUnavailable',
  'errorVtBadJson',
  'errorVtGeneric',
  'errorVtKeyExpired',
  'errorVtNoKey',
  'errorVtNotFound',
  'errorVtRateLimit',
  'errorVtReanalyzeFailed',
  'errorVtReanalyzeUnsupported',
  'errorVtRelationshipPremium',
  'errorVtUnauthorized',
  'errorVtUrlSubmit',
] as const satisfies readonly MessageKey[];

export type ErrorMessageKey = (typeof ERROR_MESSAGE_KEYS)[number];

const ERROR_KEY_SET = new Set<string>(ERROR_MESSAGE_KEYS);

export function isErrorMessageKey(key: string | undefined | null): key is ErrorMessageKey {
  return !!key && ERROR_KEY_SET.has(key);
}
