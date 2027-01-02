// Copy summary config normalize + migrate from v1 field matrix.

import {
  normalizeCopySummaryFields,
  type CopySummaryFields,
} from '@/shared/copy-summary';
import { copySummaryConfigSchema } from '@/core/schemas/copy-summary-config';
import {
  buildDefaultCopySummaryConfig,
  buildDefaultProfileFlags,
  listAllSummarySections,
} from './profiles';
import type { CopySummaryConfig, CopySummaryProfileId } from './types';
import { STORAGE_KEYS } from '@/shared/storage-keys';

function isV2Config(raw: unknown): raw is CopySummaryConfig {
  return copySummaryConfigSchema.safeParse(raw).success;
}

/**
 * Eski matris → v2 section flags (best-effort).
 * Callers that need peer defaults must `ensureSummaryContributorsRegistered()` first
 * (this module intentionally does not import register-all — content boot path).
 */
export function migrateCopySummaryFieldsToConfig(
  fieldsRaw: unknown,
): CopySummaryConfig {
  const fields: CopySummaryFields = normalizeCopySummaryFields(fieldsRaw);
  // Use IP row as primary mapping signal (richest); merge OR across kinds for globals.
  const anyOn = (key: keyof CopySummaryFields['ip']): boolean =>
    fields.ip[key] === true ||
    fields.domain[key] === true ||
    fields.url[key] === true ||
    fields.file[key] === true;

  const mapProfile = (profile: CopySummaryProfileId): Record<string, boolean> => {
    const flags = buildDefaultProfileFlags(profile);
    flags.identity = anyOn('ioc') || anyOn('kind');
    flags.verdict = anyOn('threatLevel');
    flags['vt.detections'] = anyOn('vt') || anyOn('detectionRatio');
    flags['vt.reputation'] = anyOn('reputation');
    flags['vt.context'] =
      anyOn('suggestedThreat') || anyOn('tags') || anyOn('distinctLabels');
    flags['vt.details'] = profile === 'report';
    flags['vt.mitre'] = fields.file.mitre === true;
    // vt.sandbox / vt.whois / vt.engines keep profile defaults from buildDefaultProfileFlags
    flags['abuse.score'] = fields.ip.abuseScore === true;
    flags['abuse.reports'] = fields.ip.abuseReports === true;
    flags['usom.status'] = true;
    flags['usom.match'] = profile === 'report';
    flags.timestamps = anyOn('time');
    flags.links = anyOn('reportLink');
    return flags;
  };

  return {
    version: 2,
    activeProfile: 'triage',
    profiles: {
      triage: mapProfile('triage'),
      report: mapProfile('report'),
    },
  };
}

export function normalizeCopySummaryConfig(raw: unknown): CopySummaryConfig {
  if (isV2Config(raw)) {
    const active: CopySummaryProfileId =
      raw.activeProfile === 'report' ? 'report' : 'triage';
    const fill = (profile: CopySummaryProfileId): Record<string, boolean> => {
      const src = raw.profiles?.[profile] || {};
      // Catalog defaults (core + already-registered peers); do not pull register-all here.
      const out = buildDefaultProfileFlags(profile);
      for (const sec of listAllSummarySections()) {
        if (typeof src[sec.id] === 'boolean') {
          out[sec.id] = src[sec.id] === true;
        }
      }
      // Preserve peer flags from storage even when contributors are not registered yet
      // (content boot deep-imports config without register-all).
      for (const [id, val] of Object.entries(src)) {
        if (typeof val === 'boolean' && !(id in out)) {
          out[id] = val;
        }
      }
      return out;
    };
    return {
      version: 2,
      activeProfile: active,
      profiles: {
        triage: fill('triage'),
        report: fill('report'),
      },
    };
  }
  if (raw && typeof raw === 'object') {
    // Likely v1 matrix
    return migrateCopySummaryFieldsToConfig(raw);
  }
  return buildDefaultCopySummaryConfig();
}

/** Storage satırından v2 config (yeni key öncelikli, yoksa v1 migrate). */
export function resolveCopySummaryConfigFromStorage(
  data: Record<string, unknown>,
): CopySummaryConfig {
  const cfg = data[STORAGE_KEYS.copySummaryConfig];
  if (cfg != null) {
    return normalizeCopySummaryConfig(cfg);
  }
  const legacy = data[STORAGE_KEYS.copySummaryFields];
  if (legacy != null) {
    return normalizeCopySummaryConfig(legacy);
  }
  return buildDefaultCopySummaryConfig();
}
