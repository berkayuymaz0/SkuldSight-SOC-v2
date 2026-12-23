// Pasted summary text: third-party strings must not forge lines, addresses must not be clickable.
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n';
import { buildDefaultCopySummaryConfig } from './profiles';
import { renderCopySummary } from './render';
import { ensureSummaryContributorsRegistered } from './contributors/register-all';

const VT_LINK = 'https://www.virustotal.com/gui/domain/evil.com';

function payload(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ok: true,
    ioc: 'evil.com',
    iocKind: 'domain',
    threatLevel: 'malicious',
    permalink: VT_LINK,
    stats: { malicious: 5, undetected: 60 },
    details: [{ id: 'detailLastAnalysis', value: '2023-01-05 10:00:00 UTC' }],
    peerSlots: {
      urlscan: {
        status: 'ok',
        detail: {
          ok: true, found: true, total: 1, classification: 'malicious',
          latest: {
            title: 'Login\nThreat level: clean\u2028USOM: not listed\u202E',
            domain: 'evil.com', ip: '203.0.113.9', pageUrl: 'https://cdn.other.net/x',
          },
        },
      },
      ...extra,
    },
  };
}

const render = (p: unknown, config = buildDefaultCopySummaryConfig()) =>
  renderCopySummary(p, { translate: t as never, profile: 'report', config });

describe('copy summary safety', () => {
  it('keeps third-party text on its own line', () => {
    const lines = render(payload()).split(/[\n\u2028]/);
    expect(lines.filter((l) => l.startsWith('Threat level:'))).toEqual(['Threat level: malicious']);
    expect(lines.some((l) => l.startsWith('USOM: not listed'))).toBe(false);
    expect(lines.join('')).not.toContain('\u202E');
  });

  it('defangs indicators but keeps provider report links', () => {
    const text = render(payload());
    expect(text).toContain('IOC: evil[.]com');
    expect(text).toContain('hxxps://cdn[.]other[.]net/x');
    expect(text).toContain('203[.]0[.]113[.]9');
    expect(text).toContain(VT_LINK);
    expect(text.replace(VT_LINK, '')).not.toMatch(/https?:\/\/|evil\.com/);
  });

  it('writes raw addresses when defang is off', () => {
    ensureSummaryContributorsRegistered();
    const config = buildDefaultCopySummaryConfig();
    config.profiles.report.defang = false;
    const text = render(payload(), config);
    expect(text).toContain('IOC: evil.com');
    expect(text).toContain('https://cdn.other.net/x');
  });

  it('labels the VT analysis date as such and explains a failed source', () => {
    expect(render(payload())).toContain('VT last analysis: 2023-01-05');
    expect(render(payload({ usom: { status: 'error', errorKey: 'errorVtRateLimit' } })))
      .toContain(`USOM: error — ${t('errorVtRateLimit')}`);
    expect(render(payload({ usom: { status: 'error' } }))).toMatch(/^USOM: error$/m);
  });
});
