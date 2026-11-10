// VT / Abuse / USOM summary contributors.

import { beforeEach, describe, expect, it } from 'vitest';

import { buildDefaultCopySummaryConfig } from '../profiles';
import { renderCopySummary } from '../render';
import { clearSummaryContributorsForTests } from './registry';
import {
  ensureSummaryContributorsRegistered,
  resetSummaryContributorRegistrationForTests,
} from './register-all';
import { vtSummaryContributor } from './vt';
import { abuseSummaryContributor } from './abuse';
import { usomSummaryContributor } from './usom';
import { urlscanSummaryContributor } from './urlscan';

const ctx = { profile: 'triage' as const };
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

  it('VT contribute builds detection ratio aligned with engineTotals', () => {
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
  });

  it('renderCopySummary emits peer error on first enabled section', () => {
    const cfg = buildDefaultCopySummaryConfig();
    const line = renderCopySummary(
      { iocKind: 'ip', peerSlots: { vt: { status: 'error' } } },
      { translate: t, config: cfg, profile: 'triage' },
    );
    expect(line).toContain('summaryPeerError');
  });

  it('VT respects presentation.cards status when peerSlots absent', () => {
    const disabled = vtSummaryContributor.contribute(
      {
        iocKind: 'ip',
        presentation: { cards: [{ id: 'vt', status: 'disabled' }] },
        stats: { malicious: 5, suspicious: 0, undetected: 10, harmless: 0 },
      },
      { kind: 'ip' },
    );
    expect(disabled.status).toBe('disabled');
    const cfg = buildDefaultCopySummaryConfig();
    const line = renderCopySummary(
      {
        iocKind: 'ip',
        presentation: { cards: [{ id: 'vt', status: 'disabled' }] },
        stats: { malicious: 5, suspicious: 0, undetected: 10, harmless: 0 },
      },
      { translate: t, config: cfg, profile: 'triage' },
    );
    expect(line).not.toContain('summaryVtDetections');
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

  it('vtUnavailable with ok slot stays ok', () => {
    const slice = vtSummaryContributor.contribute(
      {
        iocKind: 'ip',
        vtUnavailable: true,
        peerSlots: { vt: { status: 'ok' } },
        stats: { malicious: 1, suspicious: 0, undetected: 10, harmless: 5 },
      },
      { kind: 'ip' },
    );
    expect(slice.status).toBe('ok');
  });

  it('vtUnavailable without slot is disabled', () => {
    const slice = vtSummaryContributor.contribute(
      { iocKind: 'ip', vtUnavailable: true },
      { kind: 'ip' },
    );
    expect(slice.status).toBe('disabled');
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
      usomSummaryContributor.renderSection('usom.status', listed, t, { iocKind: 'domain' }, ctx),
    ).toContain('summaryUsomListed');

    const disabled = usomSummaryContributor.contribute(
      { iocKind: 'domain', peerSlots: { usom: { status: 'disabled' } } },
      { kind: 'domain' },
    );
    expect(
      usomSummaryContributor.renderSection('usom.status', disabled, t, { iocKind: 'domain' }, ctx),
    ).toEqual([]);
  });

  it('URLScan.io contributes canonical status and a safe result link', () => {
    const uuid = '0196d976-07f6-7aae-8a57-aa019145f31c';
    const slice = urlscanSummaryContributor.contribute(
      {
        iocKind: 'domain',
        peerSlots: {
          urlscan: {
            status: 'ok',
            signals: { threatLevel: 'malicious' },
            detail: {
              urlscan: {
                ok: true,
                found: true,
                total: 2,
                classification: 'malicious',
                latest: {
                  score: 80,
                  brands: ['PayPal'],
                  scannedAt: '2026-11-01T10:00:00.000Z',
                  title: 'Sign in',
                  domain: 'example.com',
                  pageUrl: 'https://example.com/a',
                  submittedUrl: 'https://example.com/',
                  redirected: 'yes',
                  httpStatus: '200',
                  categories: ['phishing'],
                  tags: ['login'],
                  ip: '1.2.3.4',
                  country: 'US',
                  asn: 'AS1',
                  asnName: 'Example',
                  server: 'nginx',
                  domainAgeDays: 10,
                  resultUrl: `https://urlscan.io/result/${uuid}/`,
                },
              },
            },
          },
        },
      },
      { kind: 'domain' },
    );
    expect(slice.status).toBe('ok');
    const triageStatus = urlscanSummaryContributor.renderSection(
      'urlscan.status',
      slice,
      t,
      { iocKind: 'domain' },
      ctx,
    );
    expect(triageStatus[0]).toContain('summaryUrlscanFound');
    expect(triageStatus.some((line) => line.includes('urlscanFieldScore'))).toBe(true);
    expect(triageStatus.some((line) => line.includes('summaryPeerThreatLevel'))).toBe(true);

    const reportLatest = urlscanSummaryContributor.renderSection(
      'urlscan.latest',
      slice,
      t,
      { iocKind: 'domain' },
      { profile: 'report' },
    );
    expect(reportLatest.some((line) => line.includes('urlscanFieldBrands'))).toBe(true);
    expect(reportLatest.some((line) => line.includes('urlscanFieldPageUrl'))).toBe(true);

    const reportHosting = urlscanSummaryContributor.renderSection(
      'urlscan.hosting',
      slice,
      t,
      { iocKind: 'domain' },
      { profile: 'report' },
    );
    expect(reportHosting.some((line) => line.includes('urlscanFieldIp'))).toBe(true);
    expect(reportHosting.some((line) => line.includes('urlscanFieldHosting'))).toBe(true);

    expect(
      urlscanSummaryContributor.renderSection(
        'urlscan.link',
        slice,
        t,
        { iocKind: 'domain' },
        ctx,
      )[0],
    ).toContain('urlscan.io/result');

    const badLinkSlice = urlscanSummaryContributor.contribute(
      {
        iocKind: 'domain',
        peerSlots: {
          urlscan: {
            status: 'ok',
            detail: {
              urlscan: {
                ok: true,
                found: true,
                total: 1,
                classification: 'unknown',
                latest: { resultUrl: 'https://evil.example/result/x/' },
              },
            },
          },
        },
      },
      { kind: 'domain' },
    );
    expect(
      urlscanSummaryContributor.renderSection(
        'urlscan.link',
        badLinkSlice,
        t,
        { iocKind: 'domain' },
        ctx,
      ),
    ).toEqual([]);
  });

  it('URLScan empty status uses search window days', () => {
    const slice = urlscanSummaryContributor.contribute(
      {
        iocKind: 'ip',
        peerSlots: {
          urlscan: {
            status: 'ok',
            detail: {
              urlscan: { ok: true, found: false, total: 0, searchDateLimitDays: 180 },
            },
          },
        },
      },
      { kind: 'ip' },
    );
    const lines = urlscanSummaryContributor.renderSection(
      'urlscan.status',
      slice,
      t,
      { iocKind: 'ip' },
      ctx,
    );
    expect(lines[0]).toContain('summaryUrlscanNoDataWindow');
    expect(lines[0]).toContain('180');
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
      vtSummaryContributor.renderSection('vt.whois', slice, t, { iocKind: 'domain' }, ctx)[0],
    ).toContain('summaryWhois');
    expect(
      vtSummaryContributor.renderSection('vt.engines', slice, t, { iocKind: 'domain' }, ctx)[0],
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
      }, ctx)[0],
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
      }, ctx)[0] || '';
    expect(linkLine).toContain('summaryReportLink');
    expect(linkLine).toContain('zararli-baglantilar');
  });

  it('Abuse pending does not use stale flat bag', () => {
    const slice = abuseSummaryContributor.contribute(
      {
        iocKind: 'ip',
        peerSlots: { abuse: { status: 'pending' } },
        abuseipdb: { ok: true, score: 99, abuseLink: 'https://www.abuseipdb.com/check/1.2.3.4' },
      },
      { kind: 'ip' },
    );
    expect(slice.status).toBe('pending');
    expect(slice.data).toBeUndefined();
  });

  it('USOM pending does not treat missing detail as ok', () => {
    const slice = usomSummaryContributor.contribute(
      {
        iocKind: 'domain',
        peerSlots: { usom: { status: 'pending' } },
        usom: { ok: true, listed: false },
      },
      { kind: 'domain' },
    );
    expect(slice.status).toBe('pending');
    expect(
      usomSummaryContributor.renderSection('usom.status', slice, t, { iocKind: 'domain' }, ctx),
    ).toEqual([]);
  });
});
