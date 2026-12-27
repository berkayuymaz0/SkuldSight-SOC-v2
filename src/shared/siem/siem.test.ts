// Şablon çıktıları, kaçış kuralları ve şablon doğrulaması.

// @ts-expect-error js-yaml ships no types
import yaml from 'js-yaml';
import { describe, expect, it } from 'vitest';

import { escapeSiemValue } from './escape';
import {
  DEFAULT_SIEM_TEMPLATES,
  normalizeSiemOverrides,
  renderSiemQuery,
  SIEM_KINDS,
  SIEM_PLATFORMS,
  siemTemplateFor,
  siemTemplateProblem,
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
      expect(render('sentinel', kind).replaceAll('TimeGenerated', 'Timestamp')).toBe(render('kql', kind));
    }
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
      expect(query.replace(/\\./g, '').split('"')).toHaveLength(platform === 'spl' ? 3 : 5);
    }
  });

  it('AQL', () => {
    const line = render('aql', 'url', HOSTILE).split('\n').find((text) => text.startsWith('WHERE'))!;
    expect(line.replace(/''/g, '').split("'")).toHaveLength(3);
  });

  it('Sigma: same YAML shape, wildcards taken literally', () => {
    const { detection } = sigmaRule('url', HOSTILE);
    expect(detection).toEqual({
      selection: { 'c-uri|startswith': `https://evil.com/a'b"c\\\\d\\*\\?q=1' OR 1=1 --" | delete| union x` },
      condition: 'selection',
    });
  });

  it('does not fill placeholders found in the value', () => {
    expect(render('kql', 'url', 'https://evil.com/{{uuid}}')).toContain('https://evil.com/{{uuid}}');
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
