// buildSummaryLine ve alan yardımcılarının birim testleri.

import { beforeEach, describe, expect, it } from 'vitest';

import { clearSummaryContributorsForTests } from './contributors/registry';
import {
  ensureSummaryContributorsRegistered,
  resetSummaryContributorRegistrationForTests,
} from './contributors/register-all';
import { buildSummaryLine } from './render';
import { formatReputationSummary, resolveSignatureState } from './fields';

describe('shared summary helpers', () => {
  beforeEach(() => {
    clearSummaryContributorsForTests();
    resetSummaryContributorRegistrationForTests();
    ensureSummaryContributorsRegistered();
  });

  it('buildSummaryLine includes IoC, type and VT detections by default', () => {
    const line = buildSummaryLine(
      {
        ioc: '8.8.8.8',
        iocKind: 'ip',
        stats: { malicious: 2, suspicious: 1, undetected: 60 },
      },
      (key, vars) => `${key}:${JSON.stringify(vars ?? {})}`,
    );

    expect(line).toContain('summaryIoc:');
    expect(line).toContain('8[.]8[.]8[.]8');
    expect(line).toContain('summaryType:');
    expect(line).toContain('summaryVtDetections:');
  });

  it('respects enabledFields toggles for VT detections', () => {
    const line = buildSummaryLine(
      {
        ioc: 'example.com',
        iocKind: 'domain',
        stats: { malicious: 0, suspicious: 0, undetected: 70 },
      },
      (key) => key,
      { ioc: true, kind: true, vt: false },
    );

    expect(line).toContain('summaryIoc');
    expect(line).not.toContain('summaryVtDetections');
  });

  it('formatReputationSummary returns dash for empty values', () => {
    expect(formatReputationSummary(null)).toBe('—');
    expect(formatReputationSummary(undefined)).toBe('—');
    expect(formatReputationSummary(42)).toBe('42');
  });

  it('resolveSignatureState maps VT signature_info payloads', () => {
    expect(resolveSignatureState({ verified: true })).toBe('valid');
    expect(resolveSignatureState({ verified: false })).toBe('invalid');
    expect(resolveSignatureState({ signers: ['Microsoft'] })).toBe('unknown');
    expect(resolveSignatureState({})).toBe('unknown');
  });

  it.each([
    ['Signed', 'valid'],
    ['Unsigned', 'invalid'],
    ['A certificate was explicitly revoked by its issuer.', 'invalid'],
    ['The digital signature of the object did not verify.', 'invalid'],
    ['A certificate chain processed, but terminated in a root certificate which is not trusted by the trust provider.', 'invalid'],
    ['Notarized', 'unknown'],
  ])('resolveSignatureState reads "%s" as %s', (verified, state) => {
    expect(resolveSignatureState({ verified, signers: 'Microsoft' })).toBe(state);
  });
});
