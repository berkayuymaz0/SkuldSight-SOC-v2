// Heimdal'dan gelen adresler: resmî kaynağın adı yalnız kendi sitesine bağlanır.

import { describe, expect, it } from 'vitest';

import { evidenceLink, serverLink } from './links';

describe('evidenceLink', () => {
  it.each([
    ['cisa_kev', 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog?field_cve=CVE-2024-3400'],
    ['cisa_ssvc', 'https://www.cve.org/CVERecord?id=CVE-2024-3400'],
    ['fortinet', 'https://fortiguard.fortinet.com/psirt/FG-IR-24-015'],
    ['cisco', 'https://sec.cloudapps.cisco.com/security/center/content/x'],
    ['circl_kev', 'https://vulnerability.circl.lu/api/kev/1'],
    ['metasploit', 'https://github.com/rapid7/metasploit-framework/blob/master/x.rb'],
    ['nuclei', 'https://github.com/projectdiscovery/nuclei-templates/blob/main/x.yaml'],
  ])('%s links to its own site without naming it', (source, url) => {
    expect(evidenceLink(source, url)).toEqual({ href: url, host: '' });
  });

  it.each([
    ['another site', 'cisa_kev', 'https://evil.example/kev'],
    ['a name that only ends alike', 'cisa_kev', 'https://evilcisa.gov/kev'],
    ['a name that only starts alike', 'cisa_kev', 'https://cisa.gov.evil.example/kev'],
    ['plain http', 'cisa_kev', 'http://www.cisa.gov/kev'],
    ['a user name before the host', 'cisa_kev', 'https://www.cisa.gov@evil.example/kev'],
    ['a port', 'cisa_kev', 'https://www.cisa.gov:8443/kev'],
    ['somebody else on GitHub', 'metasploit', 'https://github.com/evil/metasploit-framework'],
    ['a GitHub owner that only starts alike', 'metasploit', 'https://github.com/rapid7-evil/x'],
    ['a path that climbs out', 'metasploit', 'https://github.com/rapid7/../evil/x'],
    ['another Google sheet', 'zeroday_itw', 'https://docs.google.com/spreadsheets/d/evil/edit'],
    ['no address', 'cisa_kev', ''],
  ])('an official source has no link to %s', (_what, source, url) => {
    expect(evidenceLink(source, url)).toBeNull();
  });

  it('names the site for sources that link elsewhere, and for unknown ones', () => {
    expect(evidenceLink('circl', 'https://t.me/channel/1')).toEqual({ href: 'https://t.me/channel/1', host: 't.me' });
    expect(evidenceLink('CISA KEV', 'https://evil.example/')).toEqual({ href: 'https://evil.example/', host: 'evil.example' });
    expect(evidenceLink('constructor', 'https://evil.example/')?.host).toBe('evil.example');
  });
});

describe('serverLink', () => {
  it('shows the address the browser will really open', () => {
    expect(serverLink('https://www.github.com/a/b/')).toEqual({ href: 'https://www.github.com/a/b/', host: 'github.com', text: 'github.com/a/b/' });
    expect(serverLink('https://gıthub.com/a')?.text).toMatch(/^xn--/);
    expect(serverLink('https:\\\\evil.example\\github.com')?.text).toBe('evil.example/github.com');
  });

  it.each(['javascript:alert(1)', 'http://a.example/', 'https://github.com@evil.example/', 'x'])('refuses %s', (url) => {
    expect(serverLink(url)).toBeNull();
  });
});
