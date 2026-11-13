import { describe, expect, it } from 'vitest';
import { classifyVtTagTone, payloadToBadgeRisk } from './ioc';
import { vtThreatFromStats } from './threat-level';

describe('IOC presentation tones', () => {
  it.each(['unknown', 'neutral', '', undefined, 'unexpected'])('keeps %s unclassified', level => {
    expect(payloadToBadgeRisk({ ok: true, threatLevel: level })).toBe('unknown');
  });
  it.each(['clean', 'suspicious', 'malicious'])('preserves %s verdict', level => {
    expect(payloadToBadgeRisk({ ok: true, threatLevel: level })).toBe(level);
    expect(payloadToBadgeRisk({ ok: false, threatLevel: level })).toBe('unknown');
  });
  it.each(['unsigned', 'untrusted', 'invalid'])('does not paint %s as a good signature/tag', tag => {
    expect(classifyVtTagTone(tag)).toBe('warn');
  });
  it.each(['unknown', 'corporate', 'certificate', 'operations'])('does not infer a threat from substrings in %s', tag => {
    expect(classifyVtTagTone(tag)).toBe('neutral');
  });
  it.each(['rat', 'apt28', 'ransomware', 'trojan-win32', 'phishing', 'cve-2025-1234'])('retains threat tone for %s', tag => {
    expect(classifyVtTagTone(tag)).toBe('threat');
  });
  it('requires at least one completed analysis before displaying clean', () => {
    expect(vtThreatFromStats(undefined)).toBe('unknown');
    expect(vtThreatFromStats({})).toBe('unknown');
    expect(vtThreatFromStats({ undetected: 0, harmless: 0 })).toBe('unknown');
    expect(vtThreatFromStats({ undetected: 1 })).toBe('clean');
    expect(vtThreatFromStats({ harmless: 1 })).toBe('clean');
  });
});
