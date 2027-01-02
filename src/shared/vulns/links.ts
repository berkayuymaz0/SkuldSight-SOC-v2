// Heimdal'dan gelen adreslerin denetimi. Sunucu ele geçirilse de resmî bir kaynağın adı
// yalnız o kurumun sitesine bağlanabilir; öteki bağlantılarda gidilecek site yazar.

/** `host` also covers its subdomains. Where anyone can publish, the path must be the source's own. */
interface Home {
  host: string;
  path?: string;
}

const HOMES: Record<string, Home[]> = {
  android: [{ host: 'source.android.com' }],
  apple: [{ host: 'support.apple.com' }],
  certcc: [{ host: 'cert.org' }],
  certfr: [{ host: 'cert.cyber.gouv.fr' }, { host: 'cert.ssi.gouv.fr' }],
  chrome: [{ host: 'chromereleases.googleblog.com' }],
  circl_kev: [{ host: 'circl.lu' }],
  cisa_ics: [{ host: 'cisa.gov' }],
  cisa_kev: [{ host: 'cisa.gov' }],
  cisa_ssvc: [{ host: 'cve.org' }, { host: 'cisa.gov' }],
  cisco: [{ host: 'cisco.com' }],
  cna_exploits: [{ host: 'cve.org' }],
  cvelist: [{ host: 'cve.org' }],
  cvemon: [{ host: 'cvemon.intruder.io' }],
  epss: [{ host: 'first.org' }],
  euvd: [{ host: 'enisa.europa.eu' }],
  exploitdb: [{ host: 'exploit-db.com' }],
  fortinet: [{ host: 'fortinet.com' }, { host: 'fortiguard.com' }],
  ivanti: [{ host: 'ivanti.com' }],
  jpcert: [{ host: 'jpcert.or.jp' }],
  metasploit: [{ host: 'github.com', path: '/rapid7/metasploit-framework/' }],
  msrc: [{ host: 'msrc.microsoft.com' }],
  nuclei: [{ host: 'github.com', path: '/projectdiscovery/nuclei-templates/' }],
  nvd: [{ host: 'nvd.nist.gov' }],
  paloalto: [{ host: 'paloaltonetworks.com' }],
  rapid7: [{ host: 'rapid7.com' }],
  shadowserver: [{ host: 'shadowserver.org' }],
  vulncheck_kev: [{ host: 'vulncheck.com' }],
  vulnrichment: [{ host: 'cve.org' }, { host: 'github.com', path: '/cisagov/vulnrichment/' }],
  zdi: [{ host: 'zerodayinitiative.com' }],
  zeroday_itw: [{ host: 'docs.google.com', path: '/spreadsheets/d/1lkNJ0uQwbeC1ZTRrxdtuPLCIl7mlUreoKfSIgajnSyY/' }],
};

export interface ServerLink {
  href: string;
  host: string;
  /** Host and path as the browser reads them, for display. */
  text: string;
}

function parseHttps(raw: string): URL | null {
  const url = URL.canParse(raw) ? new URL(raw) : null;
  return url?.protocol === 'https:' && !url.username && !url.password && !url.port ? url : null;
}

/** An address the server chose; null when it must not become a link. */
export function serverLink(raw: string): ServerLink | null {
  const url = parseHttps(raw);
  if (!url) return null;
  const host = url.hostname.replace(/^www\./, '');
  return { href: url.href, host, text: `${host}${url.pathname}${url.search}` };
}

/** `host` is '' when the source's name may carry the link, and is shown beside the name otherwise. */
export function evidenceLink(source: string, raw: string): { href: string; host: string } | null {
  const url = parseHttps(raw);
  if (!url) return null;
  if (!Object.hasOwn(HOMES, source)) return { href: url.href, host: url.hostname.replace(/^www\./, '') };
  const atHome = HOMES[source]!.some(({ host, path = '/' }) =>
    (url.hostname === host || url.hostname.endsWith(`.${host}`)) && url.pathname.startsWith(path));
  return atHome ? { href: url.href, host: '' } : null;
}
