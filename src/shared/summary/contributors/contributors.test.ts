// VT / Abuse / USOM summary contributors.

import { beforeEach, describe, expect, it } from 'vitest';

import { clearSummaryContributorsForTests } from './registry';
import {
  ensureSummaryContributorsRegistered,
  resetSummaryContributorRegistrationForTests,
} from './register-all';
import { vtSummaryContributor } from './vt';
import { abuseSummaryContributor } from './abuse';
import { usomSummaryContributor } from './usom';

const t = (key: string, vars?: Record<string, unknown>) =>
  vars ? `${key}:${JSON.stringify(vars)}` : key;

describe('summary contributors', () => {
  beforeEach(() => {
    clearSummaryContributorsForTests();
    resetSummaryContributorRegistrationForTests();
    ensureSummaryContributorsRegistered();
  });

  it('VT applies to common IoC kinds and gates file-only sections', () => {
    expect(vtSummaryContributor.applies('ip')).toBe(true);
    expect(vtSummaryContributor.applies('file')).toBe(true);
    expect(vtSummaryContributor.sections.some((s) => s.id === 'vt.mitre')).toBe(true);
    const mitre = vtSummaryContributor.sections.find((s) => s.id === 'vt.mitre')!;
    expect(mitre.appliesTo).toEqual(['file']);
  });

  it('VT contribute builds detection ratio and renderSection emits error line', () => {
    const ok = vtSummaryContributor.contribute(
      {
        iocKind: 'ip',
        stats: { malicious: 1, suspicious: 0, undetected: 10, harmless: 5 },
        peerSlots: { vt: { status: 'ok' } },
      },
      { kind: 'ip' },
    );
    expect(ok.status).toBe('ok');
    expect(ok.data?.ratio).toBe('1/16');

    const errSlice = vtSummaryContributor.contribute(
      { iocKind: 'ip', peerSlots: { vt: { status: 'error' } } },
      { kind: 'ip' },
    );
    const lines = vtSummaryContributor.renderSection(
      'vt.detections',
      errSlice,
      t,
      { iocKind: 'ip' },
    );
    expect(lines[0]).toContain('summaryPeerError');
  });

  it('VT contribute builds detection ratio from peerSlots detail without flat stats', () => {
    const ok = vtSummaryContributor.contribute(
      {
        iocKind: 'ip',
        peerSlots: {
          vt: {
            status: 'ok',
            detail: { stats: { malicious: 2, suspicious: 1, undetected: 10, harmless: 5 } },
          },
        },
      },
      { kind: 'ip' },
    );
    expect(ok.status).toBe('ok');
    expect(ok.data?.ratio).toBe('3/18');
  });

  it('Abuse applies only to IP', () => {
    expect(abuseSummaryContributor.applies('ip')).toBe(true);
    expect(abuseSummaryContributor.applies('domain')).toBe(false);
  });

  it('USOM status render and skips disabled', () => {
    const listed = usomSummaryContributor.contribute(
      {
        iocKind: 'domain',
        peerSlots: { usom: { status: 'ok' } },
        usom: { ok: true, listed: true, match: { type: 'phishing' } },
      },
      { kind: 'domain' },
    );
    expect(
      usomSummaryContributor.renderSection('usom.status', listed, t, { iocKind: 'domain' }),
    ).toContain('summaryUsomListed');

    const disabled = usomSummaryContributor.contribute(
      { iocKind: 'domain', peerSlots: { usom: { status: 'disabled' } } },
      { kind: 'domain' },
    );
    expect(
      usomSummaryContributor.renderSection('usom.status', disabled, t, { iocKind: 'domain' }),
    ).toEqual([]);
  });

  it('VT whois/engines sections emit when data present', () => {
    const slice = vtSummaryContributor.contribute(
      {
        iocKind: 'domain',
        peerSlots: { vt: { status: 'ok' } },
        stats: { malicious: 0, suspicious: 0, undetected: 10, harmless: 5 },
        details: [{ id: 'detailWhois', value: 'Example Registrar · created 2020-01-01' }],
        engineBreakdown: {
          engines: [
            { engine: 'Avast', category: 'malicious' },
            { engine: 'BitDefender', category: 'malicious' },
          ],
        },
      },
      { kind: 'domain' },
    );
    expect(
      vtSummaryContributor.renderSection('vt.whois', slice, t, { iocKind: 'domain' })[0],
    ).toContain('summaryWhois');
    expect(
      vtSummaryContributor.renderSection('vt.engines', slice, t, { iocKind: 'domain' })[0],
    ).toContain('summaryFlaggingEngines');
  });

  it('Abuse categories and USOM link sections', () => {
    const abuseSlice = abuseSummaryContributor.contribute(
      {
        iocKind: 'ip',
        peerSlots: { abuse: { status: 'ok' } },
        abuseipdb: {
          ok: true,
          score: 40,
          categoryBreakdown: [
            { categoryName: 'Brute-Force', count: 5 },
            { categoryName: 'SSH', count: 2 },
          ],
        },
      },
      { kind: 'ip' },
    );
    expect(
      abuseSummaryContributor.renderSection('abuse.categories', abuseSlice, t, {
        iocKind: 'ip',
      })[0],
    ).toContain('summaryAbuseCategories');

    const usomSlice = usomSummaryContributor.contribute(
      {
        iocKind: 'domain',
        peerSlots: { usom: { status: 'ok' } },
        usom: { ok: true, listed: true, match: { id: 99, type: 'phishing' } },
      },
      { kind: 'domain' },
    );
    const linkLine =
      usomSummaryContributor.renderSection('usom.link', usomSlice, t, {
        iocKind: 'domain',
      })[0] || '';
    expect(linkLine).toContain('summaryReportLink');
    expect(linkLine).toContain('zararli-baglantilar');
  });
});
