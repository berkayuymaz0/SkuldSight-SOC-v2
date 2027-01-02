// renderCopySummary triage/report + section gating.

import { beforeEach, describe, expect, it } from 'vitest';

import { clearSummaryContributorsForTests } from './contributors/registry';
import {
  ensureSummaryContributorsRegistered,
  resetSummaryContributorRegistrationForTests,
} from './contributors/register-all';
import { buildDefaultCopySummaryConfig } from './profiles';
import { renderCopySummary } from './render';

const t = (key: string, vars?: Record<string, unknown>) =>
  vars ? `${key}:${JSON.stringify(vars)}` : key;

const ipPayload = {
  ioc: '1.2.3.4',
  iocKind: 'ip',
  threatLevel: 'suspicious',
  stats: { malicious: 2, suspicious: 1, undetected: 50, harmless: 10 },
  peerSlots: { vt: { status: 'ok' }, abuse: { status: 'disabled' }, usom: { status: 'ok' } },
  usom: { ok: true, listed: false },
  permalink: 'https://www.virustotal.com/gui/ip-address/1.2.3.4',
};

describe('renderCopySummary', () => {
  beforeEach(() => {
    clearSummaryContributorsForTests();
    resetSummaryContributorRegistrationForTests();
    ensureSummaryContributorsRegistered();
  });

  it('triage includes identity, verdict, vt detections; skips report-only sections', () => {
    const cfg = buildDefaultCopySummaryConfig();
    cfg.activeProfile = 'triage';
    const line = renderCopySummary(ipPayload, { translate: t, config: cfg, profile: 'triage' });
    expect(line).toContain('summaryIoc');
    expect(line).toContain('summaryVtDetections');
    expect(line).toContain('summaryUsomNotListed');
    expect(line).not.toContain('summaryReputation');
    expect(line).not.toContain('summaryTime');
  });

  it('omits disabled peer lines', () => {
    const cfg = buildDefaultCopySummaryConfig();
    const line = renderCopySummary(ipPayload, { translate: t, config: cfg, profile: 'triage' });
    expect(line).not.toContain('summaryAbuseScore');
    expect(line).not.toContain('AbuseIPDB');
  });

  it('honours section off flags', () => {
    const cfg = buildDefaultCopySummaryConfig();
    cfg.profiles.triage['vt.detections'] = false;
    const line = renderCopySummary(ipPayload, { translate: t, config: cfg, profile: 'triage' });
    expect(line).not.toContain('summaryVtDetections');
  });

  it('report profile adds reputation/timestamps when enabled by default', () => {
    const cfg = buildDefaultCopySummaryConfig();
    const payload = {
      ...ipPayload,
      reputation: 12,
      analysisFreshness: { days: 3, stale: false },
      peerSlots: { vt: { status: 'ok' }, abuse: { status: 'ok' }, usom: { status: 'ok' } },
      abuseipdb: { ok: true, score: 40, totalReports: 2 },
    };
    const line = renderCopySummary(payload, { translate: t, config: cfg, profile: 'report' });
    expect(line).toContain('summaryVtReputation');
    expect(line).toContain('summaryAbuseReports');
  });

  it('writes one line per source in triage, with the malware family', () => {
    const slots = {
      vt: { status: 'ok', detail: {
        stats: { malicious: 40, suspicious: 0, undetected: 20, harmless: 0 }, threatContext: { suggestedLabel: 'trojan.emotet' },
      } },
      abuse: { status: 'ok', signals: { threatLevel: 'malicious' }, detail: { abuseipdb: { ok: true, score: 90, totalReports: 7 } } },
      threatfox: { status: 'ok', detail: { ok: true, found: true, matches: [
        { malware: 'Emotet', indicator: '1.2.3.4', confidence: 90 }, { malware: 'Emotet', confidence: 50 }, { malware: 'Heodo' },
      ] } },
    };
    const lines = renderCopySummary({ ioc: '1.2.3.4', iocKind: 'ip', threatLevel: 'malicious', peerSlots: slots },
      { translate: t, profile: 'triage' }).split('\n');
    const only = (needle: string) => {
      const found = lines.filter((line) => line.includes(needle));
      expect(found, needle).toHaveLength(1);
      return found[0];
    };
    expect(only('summaryVtDetections')).toContain('trojan.emotet');
    expect(only('summaryAbuseScore')).toContain('threatMalicious');
    expect(only('ThreatFox')).toMatch(/ · Emotet, Heodo$/);
    expect(lines.join()).not.toContain('summaryDetectionRatio');
  });

  it('says when the scan ran and which sources are missing', () => {
    const line = renderCopySummary({
      ...ipPayload,
      threatLevel: 'unknown',
      savedAt: Date.UTC(2026, 0, 5, 12),
      usom: undefined,
      peerSlots: {
        vt: { status: 'skipped', errorKey: 'errorPeerStopped' },
        abuse: { status: 'disabled', errorKey: 'errorAbuseKeyExpired' },
        usom: { status: 'ok' },
      },
    }, { translate: t, profile: 'triage' });
    expect(line).toMatch(/summaryScannedAt:.*2026.*UTC/);
    expect(line).toContain('threatIncomplete');
    expect(line).toMatch(/summaryNotCompleted:.*VirusTotal/);
    expect(line).toMatch(/summaryKeysExpired:.*AbuseIPDB/);
  });

  it('says so when VirusTotal was not asked', () => {
    const line = renderCopySummary({
      ...ipPayload, stats: undefined, threatLevel: 'clean',
      peerSlots: { vt: { status: 'disabled' }, usom: { status: 'ok' } },
    }, { translate: t, profile: 'triage' });
    expect(line).toContain('summaryVtNotAsked');
  });

  it('places report links after peer sections', () => {
    const cfg = buildDefaultCopySummaryConfig();
    const line = renderCopySummary(ipPayload, { translate: t, config: cfg, profile: 'triage' });
    const vtIdx = line.indexOf('summaryVtDetections');
    const linkIdx = line.indexOf('summaryReportLink');
    expect(vtIdx).toBeGreaterThanOrEqual(0);
    expect(linkIdx).toBeGreaterThan(vtIdx);
  });

  it('reads VT/Abuse from peerSlots detail when flat bags absent', () => {
    const cfg = buildDefaultCopySummaryConfig();
    const line = renderCopySummary(
      {
        ioc: '8.8.8.8',
        iocKind: 'ip',
        threatLevel: 'suspicious',
        peerSlots: {
          vt: {
            status: 'ok',
            detail: {
              stats: { malicious: 3, suspicious: 0, undetected: 60, harmless: 5 },
              permalink: 'https://www.virustotal.com/gui/ip-address/8.8.8.8',
            },
          },
          abuse: {
            status: 'ok',
            detail: {
              abuseipdb: { ok: true, score: 55, totalReports: 4 },
            },
          },
          usom: { status: 'disabled' },
        },
      },
      { translate: t, config: cfg, profile: 'triage' },
    );
    expect(line).toContain('summaryVtDetections');
    expect(line).toContain('summaryAbuseScore');
    expect(line).toContain('summaryReportLink');
  });

  it('emits peer error on first enabled section when primary section off', () => {
    const cfg = buildDefaultCopySummaryConfig();
    cfg.profiles.triage['vt.detections'] = false;
    cfg.profiles.triage['vt.reputation'] = true;
    const line = renderCopySummary(
      { iocKind: 'ip', peerSlots: { vt: { status: 'error' } }, reputation: 12 },
      { translate: t, config: cfg, profile: 'triage' },
    );
    expect(line).toContain('summaryPeerError');
    expect(line).not.toContain('summaryVtDetections');
  });

  it('emits summaryPeersPending when a peer is still pending', () => {
    const cfg = buildDefaultCopySummaryConfig();
    const line = renderCopySummary(
      { iocKind: 'ip', peerSlots: { usom: { status: 'pending' } } },
      { translate: t, config: cfg, profile: 'triage' },
    );
    expect(line).toContain('summaryPeersPending');
  });

  it.each([
    ['threatfox', 'domain', 'ThreatFox'],
    ['urlhaus', 'url', 'URLhaus'],
    ['malwarebazaar', 'file', 'MalwareBazaar'],
    ['otx', 'ip', 'optTabOtx'],
  ])('copies %s results from wire cards and hydrated slots', (id, iocKind, name) => {
    const slot = {
      status: 'ok',
      signals: { threatLevel: id === 'otx' ? 'unknown' : 'malicious' },
      detail: id === 'otx'
        ? { ok: true, found: true, pulseCount: 1, pulses: [{ name: 'Research context' }] }
        : { ok: true, found: true, matches: [{ malware: 'Example family' }] },
    };
    for (const peerPayload of [
      { peerSlots: { [id]: slot } },
      { presentation: { cards: [{ id, ...slot }] } },
    ]) {
      for (const profile of ['triage', 'report'] as const) {
        const text = renderCopySummary({ iocKind, ...peerPayload }, { translate: t, profile });
        if (id === 'otx') {
          expect(text).toContain('otxSummaryHeader');
          // The ticket note keeps one line per source; the report has the details.
          expect(text.includes('otxSummaryPulse')).toBe(profile === 'report');
          expect(text.includes('Research context')).toBe(profile === 'report');
        } else {
          expect(text).toContain(name);
          expect(text).toContain('Example family');
        }
        if (profile === 'report') {
          expect(text).toContain(
            id === 'otx'
              ? 'summaryPeerThreatLevel:{"peer":"AlienVault OTX"'
              : `summaryPeerThreatLevel:{"peer":"${name}"`,
          );
        }
      }
    }
  });
});
