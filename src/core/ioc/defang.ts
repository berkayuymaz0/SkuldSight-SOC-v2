// IOC'leri tıklanamaz hale getirir (`hxxps://evil[.]com`); `normalize.ts` bunu geri okur.

const URL_AUTHORITY_RE = /\bh(tt)(ps?:\/\/)([^\s/?#]+)/gi;

function defangDots(host: string): string {
  return host.replace(/(?<!\[)\.(?!\])/g, '[.]');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Tek bir IoC'nin tıklanamaz hali; hash gibi değerler aynen döner. */
export function defangIoc(value: string, kind: string): string {
  if (kind === 'url') return defangText(value);
  return kind === 'ip' || kind === 'domain' ? defangDots(value) : value;
}

/**
 * Defang every http(s) URL in `text`, plus bare mentions of `hosts` and their subdomains.
 * Other dotted text (file names, versions, product names) is left alone.
 */
export function defangText(text: string, hosts: readonly string[] = []): string {
  let out = text.replace(URL_AUTHORITY_RE, (match, _tt, rest: string, authority: string) =>
    `${match[0]}${match[1] === 'T' ? 'XX' : 'xx'}${rest}${defangDots(authority)}`);
  for (const host of new Set(hosts)) {
    if (!host.includes('.')) continue;
    const mention = new RegExp(`(?<![\\w.-])(?:[\\w-]+\\.)*${escapeRegExp(host)}(?![\\w-]|\\.\\w)`, 'gi');
    out = out.replace(mention, defangDots);
  }
  return out;
}
