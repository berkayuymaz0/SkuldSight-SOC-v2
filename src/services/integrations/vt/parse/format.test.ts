import { describe, expect, it } from 'vitest';

import { formatWhoisSummary } from './format';

describe('formatWhoisSummary', () => {
  it('reads the plain-text whois VT v3 returns', () => {
    const whois = [
      'Creation Date: 2005-01-25T17:52:26Z',
      'Registrar Abuse Contact Email: abuse@example.com',
      'Registrar WHOIS Server: whois.example.com',
      'Registrar: MarkMonitor Inc.',
      'Updated Date: 2019-12-24T10:38:39Z',
    ].join('\n');
    expect(formatWhoisSummary(whois)).toBe('MarkMonitor Inc. · created 2005-01-25 · updated 2019-12-24');
  });

  it('returns an empty string when no known field is present', () => {
    expect(formatWhoisSummary('inetnum: 8.8.8.0\nRegistrar:\nstatus: x')).toBe('');
    expect(formatWhoisSummary(null)).toBe('');
  });
});
