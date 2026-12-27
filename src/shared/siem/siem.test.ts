// Şablon çıktıları, kaçış kuralları ve şablon doğrulaması.

// @ts-expect-error js-yaml ships no types
import yaml from 'js-yaml';
import { describe, expect, it } from 'vitest';

import { escapeSiemValue } from './escape';
import {
  DEFAULT_SIEM_TEMPLATES,
  normalizeSiemOverrides,
  renderSiemBulkQuery,
  renderSiemQuery,
  SIEM_KINDS,
  SIEM_PLATFORMS,
  siemTemplateFor,
  siemTemplateProblem,
  unknownSiemPlaceholder,
  type SiemKind,
  type SiemPlatform,
} from '.';

const NOW = new Date(2026, 11, 26, 23, 30);
const UUID = '3f1b7c1e-0000-4000-8000-000000000001';
const SAMPLE: Record<SiemKind, string> = {
  ip: '185.220.101.4',
  domain: 'evil.com',
  url: 'https://evil.com/a?x=1',
  file: '44D88612FEA8A8F36DE82E1278ABB02F',
};
const HOSTILE = `https://evil.com/a'b"c\\d*?q=1' OR 1=1 --" | delete\n| union x`;

const render = (platform: SiemPlatform, kind: SiemKind, ioc = SAMPLE[kind]) =>
  renderSiemQuery({ platform, kind, ioc, now: NOW, uuid: UUID, template: DEFAULT_SIEM_TEMPLATES[platform][kind] });

type SigmaRule = { id: string; title: string; detection: { selection: unknown; condition: string }; logsource: object };
const sigmaRule = (kind: SiemKind, ioc?: string) =>
  yaml.load(render('sigma', kind, ioc), { schema: yaml.JSON_SCHEMA }) as SigmaRule;

describe('built-in templates', () => {
  const all = SIEM_PLATFORMS.flatMap((platform) => SIEM_KINDS.map((kind) => [platform, kind] as const));

  it.each(all)('%s %s is valid and leaves no placeholder', (platform, kind) => {
    expect(siemTemplateProblem(platform, kind, DEFAULT_SIEM_TEMPLATES[platform][kind])).toBeNull();
    const query = render(platform, kind);
    expect(query).not.toContain('{{');
    expect(query).toContain(platform === 'sigma' && kind === 'url' ? 'evil.com/a' : kind === 'file' ? SAMPLE.file.toLowerCase() : SAMPLE[kind]);
  });

  it('names the hash column by length', () => {
    expect(render('kql', 'file')).toContain('MD5 =~');
    expect(render('kql', 'file', 'a'.repeat(40))).toContain('SHA1 =~');
    expect(render('aql', 'file', 'a'.repeat(64))).toContain('"SHA256 Hash"');
  });

  it('uses the time column of each Microsoft product', () => {
    for (const kind of SIEM_KINDS) {
      expect(render('kql', kind)).not.toContain('TimeGenerated');
      expect(render('sentinel', kind)).not.toContain('Timestamp');
    }
  });

  it('also asks firewall and sign-in tables in Sentinel, and survives missing ones', () => {
    const ip = render('sentinel', 'ip');
    for (const table of ['DeviceNetworkEvents', 'CommonSecurityLog', 'SigninLogs', 'AADNonInteractiveUserSignInLogs']) {
      expect(ip).toContain(`(${table} | where TimeGenerated > ago(7d)`);
    }
    for (const kind of SIEM_KINDS) expect(render('sentinel', kind)).toMatch(/^union isfuzzy=true\n/);
    expect(render('sentinel', 'url')).toContain('RequestURL has "evil.com"');
  });

  it('finds IPv4 peers logged in their IPv6 form', () => {
    expect(render('kql', 'ip')).toContain('RemoteIP in ("185.220.101.4", "::ffff:185.220.101.4")');
    expect(render('kql', 'ip', '2001:db8::1')).toContain('RemoteIP in ("2001:db8::1")');
  });

  it('looks for the host of a URL everywhere', () => {
    const url = 'https://evil.com:8443/a';
    expect(render('spl', 'url', url)).toContain('url_domain="evil.com"');
    expect(render('aql', 'url', url)).toContain("UTF8(payload) ILIKE '%evil.com%'");
    expect(sigmaRule('url', url).detection.selection).toEqual([{ 'c-uri|startswith': url }, { 'cs-host': 'evil.com' }]);
    expect(render('spl', 'domain')).toContain('url="*://evil.com*"');
  });

  it('looks back as many days as the user set', () => {
    const query = (platform: SiemPlatform, days?: number) =>
      renderSiemQuery({ platform, kind: 'ip', ioc: SAMPLE.ip, days, template: DEFAULT_SIEM_TEMPLATES[platform].ip });
    expect(query('kql', 30)).toContain('ago(30d)');
    expect(query('spl', 30)).toContain('earliest=-30d');
    expect(query('aql', 30)).toContain('LAST 30 DAYS');
    expect(query('kql', 0)).toContain('ago(7d)');
  });

  it('finds a URL by host name too, and marks the full matches', () => {
    const query = render('kql', 'url', 'https://evil.com:8443/a?x=1');
    expect(query).toContain('where RemoteUrl has "evil.com"\n');
    expect(query).toContain('FullUrlMatch = RemoteUrl contains "https://evil.com:8443/a?x=1"');
    expect(render('kql', 'url', 'http://[2001:db8::1]/a')).toContain('has "2001:db8::1"');
  });

  it('matches log rows that also carry the query string', () => {
    const url = 'https://evil.com/login';
    expect(render('spl', 'url', url)).toContain(`url="${url}*"`);
    expect(render('sigma', 'url', url)).toContain(`c-uri|startswith: '${url}'`);
    expect(render('aql', 'url', url)).toContain(`"URL" ILIKE '${url}%'`);
  });

  it('writes IPv6 addresses the way logs do', () => {
    expect(render('kql', 'ip', '2606:4700:0:0::1111')).toContain('"2606:4700::1111"');
  });

  it('uses the IPv6 fields of QRadar', () => {
    expect(render('aql', 'ip', '2001:db8::1')).toContain("sourcev6 = '2001:db8::1' OR destinationv6");
  });

  it('writes Sigma rules that parse as YAML', () => {
    expect(sigmaRule('domain')).toMatchObject({
      id: UUID,
      date: '2026-12-26',
      logsource: { category: 'dns_query', product: 'windows' },
      detection: {
        selection: [{ QueryName: 'evil.com' }, { 'QueryName|endswith': '.evil.com' }],
        condition: 'selection',
      },
    });
    expect(sigmaRule('file').detection.selection).toEqual({ 'Hashes|contains': `MD5=${SAMPLE.file.toLowerCase()}` });
  });
});

describe('hostile URLs stay inside the string', () => {
  it('KQL and SPL', () => {
    expect(escapeSiemValue('kql', HOSTILE)).toBe(
      `https://evil.com/a\\'b\\"c\\\\d*?q=1\\' OR 1=1 --\\" | delete| union x`,
    );
    for (const platform of ['kql', 'sentinel', 'spl'] as const) {
      const query = render(platform, 'url', HOSTILE);
      expect(query.split('\n')).toHaveLength(render(platform, 'url').split('\n').length);
      // Without escaped characters, only the template's own quotes are left.
      expect(query.replace(/\\./g, '').split('"')).toHaveLength(render(platform, 'url').split('"').length);
    }
  });

  it('AQL', () => {
    const line = render('aql', 'url', HOSTILE).split('\n').find((text) => text.startsWith('WHERE'))!;
    expect(line.replace(/''/g, '').split("'")).toHaveLength(5);
  });

  it('Sigma: same YAML shape, wildcards taken literally', () => {
    const { detection } = sigmaRule('url', HOSTILE);
    expect(detection).toEqual({
      selection: [
        { 'c-uri|startswith': `https://evil.com/a'b"c\\\\d\\*\\?q=1' OR 1=1 --" | delete| union x` },
        { 'cs-host': 'evil.com' },
      ],
      condition: 'selection',
    });
  });

  it('does not fill placeholders found in the value', () => {
    expect(render('kql', 'url', 'https://evil.com/{{uuid}}')).toContain('https://evil.com/{{uuid}}');
  });
});

describe('one query for many indicators', () => {
  const bulk = (platform: SiemPlatform, kind: SiemKind, iocs: string[]) =>
    renderSiemBulkQuery({ platform, kind, iocs, days: 14, now: NOW, uuid: UUID });

  it.each(SIEM_PLATFORMS.flatMap((platform) => SIEM_KINDS.map((kind) => [platform, kind] as const)))(
    '%s %s names all of them once and leaves no placeholder',
    (platform, kind) => {
      const second = { ip: '45.10.1.1', domain: 'bad.net', url: 'https://bad.net/x', file: 'b'.repeat(64) }[kind];
      const query = bulk(platform, kind, [SAMPLE[kind], second, second]);
      expect(query).not.toMatch(/\{\{|\u0000/);
      expect(query).toContain(second);
      expect(query).toContain(kind === 'file' ? SAMPLE.file.toLowerCase() : SAMPLE[kind].replace('?', platform === 'sigma' ? '\\?' : '?'));
      if (platform === 'sigma') expect(() => yaml.load(query)).not.toThrow();
    },
  );

  it('keeps hash types and IP versions in their own fields', () => {
    const files = bulk('kql', 'file', [SAMPLE.file, 'b'.repeat(64), 'c'.repeat(64)]);
    expect(files).toContain(`MD5 =~ "${SAMPLE.file.toLowerCase()}" or SHA256 in~ (`);
    expect(bulk('aql', 'ip', ['45.10.1.1', '45.10.1.2', '2001:db8::1']))
      .toContain("sourceip IN ('45.10.1.1', '45.10.1.2') OR destinationip IN ('45.10.1.1', '45.10.1.2') OR sourcev6 = '2001:db8::1'");
  });

  it('keeps hostile URLs inside their strings', () => {
    const quotes = (query: string) => query.replace(/\\./g, '').split('"').length;
    const plain = ['https://a.com/x', 'https://evil.com/y'];
    for (const platform of ['kql', 'sentinel', 'spl'] as const) {
      expect(quotes(bulk(platform, 'url', ['https://a.com/x', HOSTILE]))).toBe(quotes(bulk(platform, 'url', plain)));
    }
    expect(bulk('kql', 'url', ['https://a.com/{{uuid}}', 'https://b.com/{{ioc}}'])).toContain('https://a.com/{{uuid}}');
  });
});

describe('user templates', () => {
  it('refuses a template without the IoC, too long, or with an unquoted URL', () => {
    expect(siemTemplateProblem('kql', 'ip', 'DeviceNetworkEvents')).toBe('missing-ioc');
    expect(siemTemplateProblem('kql', 'ip', `{{ioc}}${'x'.repeat(9000)}`)).toBe('too-long');
    expect(siemTemplateProblem('spl', 'url', 'url={{ioc}}')).toBe('unquoted');
    expect(siemTemplateProblem('kql', 'url', "T | where U == @'{{ioc}}'")).toBe('unquoted');
    expect(siemTemplateProblem('spl', 'url', 'a="b"\nurl="{{ioc}}"')).toBeNull();
    expect(siemTemplateProblem('spl', 'ip', 'src={{ioc}}')).toBeNull();
    expect(siemTemplateProblem('kql', 'url', 'T | where U has "{{host}}"')).toBeNull();
    expect(siemTemplateProblem('kql', 'ip', 'T | where IP == "{{ioc}}" and X == "{{user}}"')).toBe('unknown-placeholder');
    expect(unknownSiemPlaceholder('"{{ ioc }}" {{ioc}}')).toBe('{{ ioc }}');
    // Saved by an earlier version: never dropped.
    expect(normalizeSiemOverrides({ kql: { ip: '"{{ioc}}" {{user}}' } })).toEqual({ kql: { ip: '"{{ioc}}" {{user}}' } });
  });

  it('keeps only real changes from storage', () => {
    const overrides = normalizeSiemOverrides({
      kql: { ip: 'T | where IP == "{{ioc}}"', domain: DEFAULT_SIEM_TEMPLATES.kql.domain, url: 5 },
      spl: { url: 'url={{ioc}}' },
      other: { ip: '{{ioc}}' },
    });
    expect(overrides).toEqual({ kql: { ip: 'T | where IP == "{{ioc}}"' } });
    expect(siemTemplateFor(overrides, 'kql', 'ip')).toBe('T | where IP == "{{ioc}}"');
    expect(siemTemplateFor(overrides, 'kql', 'url')).toBe(DEFAULT_SIEM_TEMPLATES.kql.url);
    expect(normalizeSiemOverrides(null)).toEqual({});
  });
});
