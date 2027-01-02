// Raporlarda sık geçen, tek başına gösterge olmayan servis alan adları.

import { registrableDomain } from '@/core/ioc/validate/domain';

/** Registered domains only; a match never hides an indicator, "select all" only leaves it out. */
const COMMON_DOMAINS: ReadonlySet<string> = new Set([
  'adobe.com',
  'akamai.net',
  'amazon.com',
  'amazonaws.com',
  'android.com',
  'apache.org',
  'apple.com',
  'bing.com',
  'bleepingcomputer.com',
  'cisa.gov',
  'cloudflare.com',
  'cloudfront.net',
  'debian.org',
  'digicert.com',
  'docker.com',
  'facebook.com',
  'first.org',
  'github.com',
  'githubusercontent.com',
  'gitlab.com',
  'google-analytics.com',
  'google.com',
  'googleapis.com',
  'googletagmanager.com',
  'gstatic.com',
  'instagram.com',
  'linkedin.com',
  'live.com',
  'medium.com',
  'microsoft.com',
  'microsoftonline.com',
  'mitre.org',
  'mozilla.org',
  'msftconnecttest.com',
  'nist.gov',
  'npmjs.com',
  'office.com',
  'office365.com',
  'openssl.org',
  'pypi.org',
  'python.org',
  'reddit.com',
  'siberguvenlik.gov.tr',
  'slack.com',
  'stackoverflow.com',
  'telegram.org',
  'twitter.com',
  'ubuntu.com',
  'urlscan.io',
  'usom.gov.tr',
  'virustotal.com',
  'w3.org',
  'whatsapp.com',
  'wikipedia.org',
  'windows.com',
  'windowsupdate.com',
  'wordpress.org',
  'x.com',
  'youtube.com',
  'zoom.us',
]);

/**
 * Anyone can put files here, so a full address or a customer's own subdomain can be the
 * indicator itself. Only the bare service name still counts as common.
 */
const SHARED_HOSTING: readonly string[] = [
  'amazonaws.com',
  's3.amazonaws.com',
  'cloudfront.net',
  'docs.google.com',
  'drive.google.com',
  'sites.google.com',
  'firebasestorage.googleapis.com',
  'storage.googleapis.com',
  'github.com',
  'githubusercontent.com',
  'raw.githubusercontent.com',
  'gitlab.com',
  'onedrive.live.com',
];

function isUserContent(kind: string, value: string, host: string): boolean {
  if (!SHARED_HOSTING.some((service) => host === service || host.endsWith(`.${service}`))) {
    return false;
  }
  if (kind === 'url') {
    const { pathname, search } = new URL(value);
    if (pathname !== '/' || search) {
      return true;
    }
  }
  return !SHARED_HOSTING.includes(host.replace(/^www\./, ''));
}

function hostOf(kind: string, value: string): string {
  if (kind === 'domain') {
    return value;
  }
  if (kind !== 'url') {
    return '';
  }
  try {
    return new URL(value).hostname;
  } catch {
    return '';
  }
}

/** True for a well-known service or for the page's own site (`microsoft.com.evil.io` is neither). */
export function isCommonOrOwnDomain(kind: string, value: string, pageHost = ''): boolean {
  const host = hostOf(kind, value).toLowerCase();
  const domain = registrableDomain(host);
  if (!domain || isUserContent(kind, value, host)) {
    return false;
  }
  return COMMON_DOMAINS.has(domain) || domain === registrableDomain(pageHost);
}
