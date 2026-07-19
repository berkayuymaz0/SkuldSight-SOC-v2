// Copy summary config normalize + migrate from v1 field matrix.

import {
  normalizeCopySummaryFields,
  type CopySummaryFields,
} from '@/shared/copy-summary';
import {
  buildDefaultCopySummaryConfig,
  buildDefaultProfileFlags,
  listAllSummarySections,
} from './profiles';
import type { CopySummaryConfig, CopySummaryProfileId } from './types';

function isV2Config(raw: unknown): raw is CopySummaryConfig {
  return !!(
    raw &&
    typeof raw === 'object' &&
    (raw as CopySummaryConfig).version === 2 &&
    (raw as CopySummaryConfig).profiles &&
    typeof (raw as CopySummaryConfig).profiles === 'object'
  );
}

/** Eski matris → v2 section flags (best-effort). */
export function migrateCopySummaryFieldsToConfig(
  fieldsRaw: unknown,
): CopySummaryConfig {
  const fields: CopySummaryFields = normalizeCopySummaryFields(fieldsRaw);
  const base = buildDefaultCopySummaryConfig();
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
    flags['vt.sandbox'] = profile === 'report' && fields.file.mitre === true;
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
      const out = buildDefaultProfileFlags(profile);
      for (const sec of listAllSummarySections()) {
        if (typeof src[sec.id] === 'boolean') {
          out[sec.id] = src[sec.id] === true;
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
      kindOverrides: raw.kindOverrides,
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
  if (data.vtCopySummaryConfig != null) {
    return normalizeCopySummaryConfig(data.vtCopySummaryConfig);
  }
  if (data[STORAGE_KEYS_COPY_LEGACY] != null || data.vtCopySummaryFields != null) {
    return normalizeCopySummaryConfig(data.vtCopySummaryFields);
  }
  return buildDefaultCopySummaryConfig();
}

const STORAGE_KEYS_COPY_LEGACY = 'vtCopySummaryFields';

