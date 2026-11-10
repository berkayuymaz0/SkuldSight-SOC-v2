// Copy-summary threat label mapping.

import { describe, expect, it } from 'vitest';

import { localizedThreatLevel, peerDisplayName } from './threat-labels';

const t = (key: string) => key;

describe('localizedThreatLevel', () => {
  it('maps schema unknown separately from UI neutral', () => {
    expect(localizedThreatLevel('unknown', t)).toBe('threatUnknown');
    expect(localizedThreatLevel('neutral', t)).toBe('threatNeutral');
    expect(localizedThreatLevel('malicious', t)).toBe('threatMalicious');
  });

  it('falls back unknown for unrecognized values', () => {
    expect(localizedThreatLevel('SEVERITY_HIGH', t)).toBe('threatUnknown');
    expect(localizedThreatLevel('', t)).toBe('threatUnknown');
  });
});

describe('peerDisplayName', () => {
  it('maps urlscan to URLScan.io', () => {
    expect(peerDisplayName('urlscan')).toBe('URLScan.io');
    expect(peerDisplayName('abuse')).toBe('AbuseIPDB');
  });
});
