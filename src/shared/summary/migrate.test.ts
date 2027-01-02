// v1 matris → v2 config migration.

import { describe, expect, it } from 'vitest';

import { migrateCopySummaryFieldsToConfig, normalizeCopySummaryConfig } from './config';
import { ensureSummaryContributorsRegistered } from './contributors/register-all';
import { defaultCopySummaryFields } from '@/shared/copy-summary';

describe('copy summary migrate', () => {
  it('maps v1 field matrix onto section flags', () => {
    ensureSummaryContributorsRegistered();
    const fields = defaultCopySummaryFields();
    for (const kind of ['ip', 'domain', 'url', 'file'] as const) {
      fields[kind].time = false;
      fields[kind].vt = true;
      fields[kind].threatLevel = true;
      fields[kind].reportLink = true;
    }
    fields.ip.abuseScore = true;

    const cfg = migrateCopySummaryFieldsToConfig(fields);
    expect(cfg.version).toBe(2);
    expect(cfg.profiles.triage['vt.detections']).toBe(true);
    expect(cfg.profiles.triage.verdict).toBe(true);
    expect(cfg.profiles.triage['abuse.score']).toBe(true);
    expect(cfg.profiles.triage.timestamps).toBe(false);
    expect(cfg.profiles.triage.links).toBe(true);
  });

  it('migrate keeps vt.sandbox independent of file.mitre', () => {
    ensureSummaryContributorsRegistered();
    const fields = defaultCopySummaryFields();
    fields.file.mitre = false;
    const cfg = migrateCopySummaryFieldsToConfig(fields);
    expect(cfg.profiles.report['vt.sandbox']).toBe(true);
    expect(cfg.profiles.report['vt.mitre']).toBe(false);
  });

  it('normalize accepts already-v2 config', () => {
    const raw = {
      version: 2 as const,
      activeProfile: 'report' as const,
      profiles: {
        triage: { identity: true, verdict: false },
        report: { identity: true, verdict: true },
      },
    };
    const cfg = normalizeCopySummaryConfig(raw);
    expect(cfg.activeProfile).toBe('report');
    expect(cfg.profiles.report.verdict).toBe(true);
  });

  it('adds new TI sections to saved profiles without overwriting explicit choices', () => {
    // normalize itself does not pull register-all (content boot); callers that need
    // catalog fill for missing peer keys must ensure first (options UI).
    ensureSummaryContributorsRegistered();
    const cfg = normalizeCopySummaryConfig({
      version: 2,
      activeProfile: 'triage',
      profiles: {
        triage: { 'vt.detections': false, 'otx.context': false },
        report: { 'urlhaus.status': false },
      },
    });
    for (const profile of ['triage', 'report'] as const) {
      expect(cfg.profiles[profile]['threatfox.status']).toBe(true);
      expect(cfg.profiles[profile]['malwarebazaar.status']).toBe(true);
    }
    expect(cfg.profiles.triage['urlhaus.status']).toBe(true);
    expect(cfg.profiles.report['otx.context']).toBe(true);
    expect(cfg.profiles.triage['vt.detections']).toBe(false);
    expect(cfg.profiles.triage['otx.context']).toBe(false);
    expect(cfg.profiles.report['urlhaus.status']).toBe(false);
  });

  it('normalize rejects array profiles as not-v2', () => {
    const cfg = normalizeCopySummaryConfig({
      version: 2,
      activeProfile: 'triage',
      profiles: [],
    });
    expect(cfg.version).toBe(2);
    expect(cfg.profiles.triage.identity).toBe(true);
  });
});
