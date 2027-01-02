// PeerLookupData envelope → legacy flat ScanPayload alanları (Chrome-free).
// presentation / plugins / popup peer-lookup tek kaynak kullanır.

import { unwrapPeerData, type PeerLookupData } from '@/shared/integrations/peer-data';

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

export function vtToLegacyFields(data: PeerLookupData | unknown): Record<string, unknown> {
  const { detail, signals } = unwrapPeerData(data);
  const fields: Record<string, unknown> = {};
  if (isPlainObject(detail)) {
    Object.assign(fields, detail);
  }
  if (signals?.threatLevel) {
    if (fields.threatLevel == null) {
      fields.threatLevel = signals.threatLevel;
    }
    if (fields.threatLevelVt == null) {
      fields.threatLevelVt = signals.threatLevel;
    }
  }
  return fields;
}

export function vtToLegacyErrorFields(row: {
  error?: string;
  errorKey?: string;
  status?: string;
}): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  if (row.error) {
    fields.error = row.error;
  }
  if (row.errorKey) {
    fields.errorKey = row.errorKey;
  }
  // vtUnavailable = not configured / key missing — not timeout, 429, or generic error.
  if (
    row.status === 'disabled' ||
    row.errorKey === 'errorVtNoKey' ||
    row.errorKey === 'errorVtKeyExpired'
  ) {
    fields.vtUnavailable = true;
  }
  return fields;
}

export function abuseToLegacyFields(data: PeerLookupData | unknown): Record<string, unknown> {
  const { detail, signals } = unwrapPeerData(data);
  const fields: Record<string, unknown> = {};
  if (!isPlainObject(detail)) {
    if (signals?.threatLevel) {
      fields.threatLevelAbuse = signals.threatLevel;
    }
    return fields;
  }
  if (detail.abuseipdb) {
    fields.abuseipdb = detail.abuseipdb;
  } else {
    fields.abuseipdb = detail;
  }
  const level =
    (typeof detail.threatLevelAbuse === 'string' && detail.threatLevelAbuse) ||
    signals?.threatLevel;
  if (typeof level === 'string') {
    fields.threatLevelAbuse = level;
  }
  return fields;
}

export function usomToLegacyFields(data: PeerLookupData | unknown): Record<string, unknown> {
  const { detail, signals } = unwrapPeerData(data);
  const fields: Record<string, unknown> = {};
  if (!isPlainObject(detail)) {
    if (signals?.threatLevel) {
      fields.threatLevelUsom = signals.threatLevel;
    }
    return fields;
  }
  fields.usom = detail.usom ?? detail;
  const level =
    (typeof detail.threatLevelUsom === 'string' && detail.threatLevelUsom) ||
    signals?.threatLevel;
  if (typeof level === 'string') {
    fields.threatLevelUsom = level;
  }
  return fields;
}

/** Canonical-only peers do not add another legacy flat truth model. */
export function urlscanToLegacyFields(_data: PeerLookupData | unknown): Record<string, unknown> {
  return {};
}

/** abuse.ch sources keep their typed details only in canonical peer slots/cards. */
export function abusechToLegacyFields(_data: PeerLookupData | unknown): Record<string, unknown> {
  return {};
}

/** Keyless sources live only in canonical peer slots/cards. */
export function keylessToLegacyFields(_data: PeerLookupData | unknown): Record<string, unknown> {
  return {};
}

/** Bilinen peer id → legacy flat alan dönüştürücü (tek kaynak). */
export const PEER_TO_FLAT: Record<
  string,
  (data: PeerLookupData | unknown) => Record<string, unknown>
> = {
  // OTX is canonical-only; no legacy flat fields.
  otx: (_data) => ({}),
  internetdb: keylessToLegacyFields,
  hashlookup: keylessToLegacyFields,
  dshield: keylessToLegacyFields,
  layer3intel: keylessToLegacyFields,
  spamhaus: keylessToLegacyFields,
  vt: vtToLegacyFields,
  abuse: abuseToLegacyFields,
  urlscan: urlscanToLegacyFields,
  threatfox: abusechToLegacyFields,
  urlhaus: abusechToLegacyFields,
  malwarebazaar: abusechToLegacyFields,
  usom: usomToLegacyFields,
};

export function hasPeerToFlat(peerId: string): boolean {
  return Object.prototype.hasOwnProperty.call(PEER_TO_FLAT, peerId);
}

/** presentation.cards / RUN_INTEGRATION_LOOKUP → flat alan yazımı. */
export function applyPeerDetailToFlat(
  payload: Record<string, unknown>,
  peerId: string,
  data: PeerLookupData | unknown,
  opts: { markVtError?: boolean } = {},
): void {
  const toFlat = PEER_TO_FLAT[peerId];
  if (!toFlat) {
    return;
  }
  Object.assign(payload, toFlat(data));
  if (peerId === 'vt' && opts.markVtError) {
    payload.vtUnavailable = true;
  }
}
