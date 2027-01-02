// Deterministic stand-in for VirusTotal / AbuseIPDB / USOM during store-asset capture.
//
// Chrome is launched with --host-resolver-rules so every host resolves to this
// server, and with --ignore-certificate-errors so a self-signed certificate is accepted. The
// extension keeps using its real URLs, host permissions and CSP connect-src; only DNS changes.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MOCK, VT_OVERALL_QUOTAS, VT_USER_ME } from './fixtures/mock-responses.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = join(HERE, '.cache');

export const MOCK_PORT = 8443;

export const MOCK_HOSTS = ['www.virustotal.com', 'api.abuseipdb.com', 'siberguvenlik.gov.tr', 'www.spamhaus.org'];

/** Chrome flag that points every host at this server, so a capture never reaches the network. */
export function hostResolverRules(port = MOCK_PORT) {
  return `MAP * 127.0.0.1:${port}`;
}

function ensureCertificate() {
  mkdirSync(CACHE_DIR, { recursive: true });
  const keyPath = join(CACHE_DIR, 'mock-key.pem');
  const certPath = join(CACHE_DIR, 'mock-cert.pem');
  if (!existsSync(keyPath) || !existsSync(certPath)) {
    const res = spawnSync(
      'openssl',
      [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
        '-keyout', keyPath,
        '-out', certPath,
        '-days', '3650',
        '-subj', '/CN=skuldsight-store-assets',
        '-addext', `subjectAltName=DNS:${MOCK_HOSTS.join(',DNS:')},IP:127.0.0.1`,
      ],
      { encoding: 'utf8' },
    );
    if (res.status !== 0) {
      throw new Error(`openssl failed while generating the mock certificate:\n${res.stderr}`);
    }
  }
  return { key: readFileSync(keyPath), cert: readFileSync(certPath) };
}

function json(res, body, status = 200) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(text),
    'access-control-allow-origin': '*',
  });
  res.end(text);
}

const VT_COLLECTION_HANDLERS = {
  ip_addresses: (id) => MOCK.vtIp(decodeURIComponent(id)),
  domains: (id) => MOCK.vtDomain(decodeURIComponent(id)),
  files: () => MOCK.vtFile(),
  urls: () => MOCK.vtUrl(),
};

function handleVirusTotal(url, res) {
  const parts = url.pathname.split('/').filter(Boolean); // api, v3, <collection>, <id>, [rel]
  if (parts[0] !== 'api' || parts[1] !== 'v3') return json(res, { error: { code: 'NotFoundError' } }, 404);

  const [, , collection, id, relationship] = parts;

  if (collection === 'users') {
    if (relationship === 'overall_quotas') return json(res, VT_OVERALL_QUOTAS);
    return json(res, VT_USER_ME);
  }
  if (collection === 'analyses') {
    return json(res, { data: { id, type: 'analysis', attributes: { status: 'completed' } } });
  }
  const handler = VT_COLLECTION_HANDLERS[collection];
  if (!handler) return json(res, { error: { code: 'NotFoundError' } }, 404);
  if (relationship) return json(res, MOCK.vtRelation(relationship));
  return json(res, handler(id ?? ''));
}

function handleAbuseIpdb(url, res) {
  const ip = url.searchParams.get('ipAddress') ?? '';
  if (url.pathname === '/api/v2/check') {
    return json(res, MOCK.abuseCheck(ip, url.searchParams.get('maxAgeInDays')));
  }
  if (url.pathname === '/api/v2/reports') {
    return json(res, MOCK.abuseReports(ip));
  }
  return json(res, { errors: [{ detail: 'Not found' }] }, 404);
}

function handleUsom(url, res) {
  if (url.pathname === '/api/address/index') {
    return json(res, MOCK.usomIndex(url.searchParams.get('q')));
  }
  // Incident feed is seeded straight into vtNewsCache; answer with a valid empty envelope.
  return json(res, { models: [], totalCount: 0, page: 0, pageCount: 0 });
}

/** Spamhaus DROP is on by default; one row from an unused range, then the count line. */
function handleSpamhaus(url, res) {
  const cidr = url.pathname.endsWith('drop_v6.json') ? '2001:db8::/32' : '203.0.113.0/24';
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(`${JSON.stringify({ cidr, sblid: 'SBL1' })}\n${JSON.stringify({ type: 'metadata', records: 1 })}\n`);
}

/**
 * Starts the mock API. Resolves with `{ close, requests }` where `requests` accumulates
 * "host path" strings so callers can assert the extension actually reached the mock.
 * `setDelay(ms)` holds answers back, so a recording can show the loading state.
 */
export function startMockApi({ port = MOCK_PORT, verbose = false } = {}) {
  const credentials = ensureCertificate();
  const requests = [];
  let delayMs = 0;

  const server = createServer(credentials, async (req, res) => {
    const host = String(req.headers.host ?? '').split(':')[0];
    const url = new URL(req.url ?? '/', `https://${host}`);
    requests.push(`${host}${url.pathname}`);
    if (verbose) console.log(`  mock ← ${req.method} ${host}${url.pathname}`);

    if (delayMs) await new Promise((done) => setTimeout(done, delayMs));

    try {
      if (host === 'www.virustotal.com') return handleVirusTotal(url, res);
      if (host === 'api.abuseipdb.com') return handleAbuseIpdb(url, res);
      if (host === 'siberguvenlik.gov.tr') return handleUsom(url, res);
      if (host === 'www.spamhaus.org') return handleSpamhaus(url, res);
      return json(res, { error: `unmapped host ${host}` }, 502);
    } catch (err) {
      return json(res, { error: String(err) }, 500);
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      resolve({
        requests,
        setDelay: (ms) => {
          delayMs = ms;
        },
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { requests } = await startMockApi({ verbose: true });
  console.log(`mock-api listening on https://127.0.0.1:${MOCK_PORT}`);
  console.log(`host-resolver-rules: ${hostResolverRules()}`);
  process.on('SIGINT', () => {
    console.log(`\n${requests.length} requests served`);
    process.exit(0);
  });
}
