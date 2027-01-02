import { describe, expect, it } from 'vitest';

import {
  defaultIntegrationEnabledMap,
  INTEGRATION_CATALOG,
  normalizeIntegrationEnabledMap,
} from './catalog';

it('tests connections without naming an IP address', () => {
  for (const { id, check } of INTEGRATION_CATALOG) {
    expect(new URL(check.url).pathname, id).not.toMatch(/\d+\.\d+\.\d+\.\d+/);
  }
});

describe('normalizeIntegrationEnabledMap', () => {
  it('returns defaults for null/undefined/non-object raw', () => {
    expect(normalizeIntegrationEnabledMap(null)).toEqual(defaultIntegrationEnabledMap());
    expect(normalizeIntegrationEnabledMap(undefined)).toEqual(defaultIntegrationEnabledMap());
    expect(normalizeIntegrationEnabledMap('nope')).toEqual(defaultIntegrationEnabledMap());
  });

  it('merges a partial object map over defaults', () => {
    const out = normalizeIntegrationEnabledMap({ abuse: false });
    expect(out).toEqual({ ...defaultIntegrationEnabledMap(), abuse: false });
  });

  it('migrates legacy boolean vtIntegrationEnabled=true to { vt: true } over defaults', () => {
    const out = normalizeIntegrationEnabledMap(true);
    expect(out).toEqual({ ...defaultIntegrationEnabledMap(), vt: true });
  });

  it('migrates legacy boolean vtIntegrationEnabled=false and keeps vt disabled', () => {
    const out = normalizeIntegrationEnabledMap(false);
    expect(out.vt).toBe(false);
    expect(out).toEqual({ ...defaultIntegrationEnabledMap(), vt: false });
    // Non-vt peers keep their catalog defaults (not force-disabled by the legacy flag).
    expect(out.abuse).toBe(defaultIntegrationEnabledMap().abuse);
    expect(out.usom).toBe(defaultIntegrationEnabledMap().usom);
  });
});
