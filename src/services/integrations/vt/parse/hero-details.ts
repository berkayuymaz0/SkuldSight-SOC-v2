// VT yanıtından popup hero özeti ve IoC türüne göre detay satırları üretir.

import type { DetectedIoc } from '@/core/ioc/detect';
import { mapTagsToHeroChips } from '@/shared/ioc';
import { resolveSignatureState } from '@/shared/summary';
import {
  formatBytes,
  formatDnsRecordValues,
  formatHttpsCertSummary,
  formatRedirectChain,
  formatVtUnix,
  formatWhoisSummary,
  stringifyCategories,
  truncateStr,
} from './format';
import type {
  DetailRow,
  HeroSummary,
  ThreatContext,
  ThreatSeverity,
  VtJson,
} from './types';

// IoC türüne göre hero başlığı, etiket chip'leri ve tehdit bağlamı chip'lerini birleştirir.
export function buildHeroSummary(
  kind: string,
  detected: DetectedIoc,
  attrs: unknown,
  threatContext: ThreatContext | null | undefined,
  reputation: number | string | null | undefined,
  threatSeverity: ThreatSeverity | null | undefined,
): HeroSummary {
  const out: HeroSummary = { subtitle: '', iocDisplay: '', tagChips: [], chips: [] };
  const tc = threatContext || {
    summary: { malicious: 0, suspicious: 0, totalEngines: 0, vendorsFlagging: 0 },
    suggestedLabel: '',
    popularNames: [],
    popularCategories: [],
    distinctLabels: [],
  };
  const a = (attrs && typeof attrs === 'object' ? attrs : {}) as Record<string, unknown>;
  if (tc.suggestedLabel) {
    out.chips.push({ type: 'label', value: tc.suggestedLabel });
  }
  if (threatSeverity?.level) {
    out.chips.push({
      type: 'severity',
      level: String(threatSeverity.level),
      value: String(threatSeverity.level).replace(/^SEVERITY_/, ''),
    });
  }
  out.tagChips = mapTagsToHeroChips(a.tags, 12);
  if (reputation !== null && reputation !== undefined && reputation !== '') {
    const rn = Number(reputation);
    if (!(kind === 'ip' && Number.isFinite(rn) && rn === 0)) {
      out.chips.push({ type: 'reputation', value: String(reputation) });
    }
  }
  switch (kind) {
    case 'file': {
      const name =
        (a.meaningful_name && String(a.meaningful_name).trim()) ||
        (Array.isArray(a.names) && a.names[0] && String(a.names[0]).trim()) ||
        '';
      out.iocDisplay = (detected && detected.value) || String(a.sha256 || '');
      const sub: string[] = [];
      if (name) {
        sub.push(name);
      }
      const sig = (a.signature_info || {}) as Record<string, unknown>;
      const sigState = resolveSignatureState(sig);
      if (sigState === 'valid' || sigState === 'invalid') {
        out.chips.push({ type: 'signature', state: sigState });
      }
      if (a.type_description || a.type_tag) {
        sub.push(String(a.type_description || a.type_tag));
      }
      out.subtitle = sub.join(' · ');
      break;
    }
    case 'domain': {
      out.iocDisplay = detected.value || '';
      break;
    }
    case 'ip': {
      out.iocDisplay = detected.value || '';
      break;
    }
    case 'url': {
      const original = detected.value || '';
      out.iocDisplay = original;
      const redir = formatRedirectChain(a.redirection_chain, 3);
      if (redir) {
        out.chips.push({ type: 'redirect', value: redir });
      }
      if (a.last_http_response_code != null && a.last_http_response_code !== '') {
        out.chips.push({
          type: 'http',
          value: `HTTP ${String(a.last_http_response_code)}`,
        });
      }
      break;
    }
    default:
      out.iocDisplay = detected.value || '';
      break;
  }
  return out;
}

// VT v3 object attributes'tan popup detay satırları üretir (id anahtarları i18n için UI'da çözülür).
export function extractIocDetails(kind: string, data: unknown): DetailRow[] {
  const d = data as VtJson;
  const attrs = d?.data?.attributes;
  if (!attrs) {
    return [];
  }
  const rows: DetailRow[] = [];
  const MAX_ROWS = kind === 'file' ? 18 : 16;
  function add(id: string, val: unknown): void {
    if (rows.length >= MAX_ROWS) {
      return;
    }
    if (val === null || val === undefined) {
      return;
    }
    let s = String(val).replace(/\s+/g, ' ').trim();
    if (!s) {
      return;
    }
    if (s.length > 2000) {
      s = `${s.slice(0, 1997)}…`;
    }
    rows.push({ id, value: s });
  }

  switch (kind) {
    case 'file': {
      const name =
        (attrs.meaningful_name && String(attrs.meaningful_name).trim()) ||
        (Array.isArray(attrs.names) && attrs.names[0] && String(attrs.names[0]).trim()) ||
        '';
      add('detailFileName', name);
      if (attrs.size !== undefined && attrs.size !== null && attrs.size !== '') {
        add('detailFileSize', formatBytes(Number(attrs.size)));
      }
      add('detailFileType', attrs.type_description || attrs.type_tag);
      const sig = (attrs.signature_info || {}) as Record<string, unknown>;
      if (sig.product) {
        add('detailProduct', sig.product);
      }
      if (sig.description && String(sig.description).trim() && sig.description !== sig.product) {
        add('detailDescription', sig.description);
      }
      if (sig.signers) {
        const signerStr = Array.isArray(sig.signers)
          ? sig.signers.filter((x) => x).join(', ')
          : String(sig.signers);
        add('detailSigners', signerStr);
      }
      if (sig.copyright) {
        add('detailCopyright', sig.copyright);
      }
      const sigState = resolveSignatureState(sig);
      if (sigState !== 'unknown' || (sig.signers && String(sig.signers).length)) {
        add('detailSignatureStatus', sigState);
      }
      add('detailMd5', attrs.md5);
      add('detailSha1', attrs.sha1);
      add('detailSha256', attrs.sha256);
      add('detailMagic', attrs.magic);
      if (attrs.times_submitted != null && attrs.times_submitted !== '') {
        add('detailTimesSubmitted', String(attrs.times_submitted));
      }
      const pivotFlags: string[] = [];
      if (attrs.has_contacted_ips_with_detections) {
        pivotFlags.push('malicious IPs');
      }
      if (attrs.has_contacted_domains_with_detections) {
        pivotFlags.push('malicious domains');
      }
      if (attrs.has_contacted_urls_with_detections) {
        pivotFlags.push('malicious URLs');
      }
      if (pivotFlags.length) {
        add('detailContactedWithDetections', pivotFlags.join(', '));
      }
      add('detailFirstSeen', formatVtUnix(attrs.first_submission_date));
      add('detailLastSeen', formatVtUnix(attrs.last_submission_date));
      add('detailLastAnalysis', formatVtUnix(attrs.last_analysis_date));
      break;
    }
    case 'domain': {
      add('detailRegistrar', attrs.registrar);
      const whois = formatWhoisSummary(attrs.whois);
      if (whois) {
        add('detailWhois', whois);
      }
      const dcats = stringifyCategories(attrs.categories);
      if (dcats) {
        add('detailCategories', dcats);
      }
      add('detailCreationDate', formatVtUnix(attrs.creation_date));
      add('detailLastAnalysis', formatVtUnix(attrs.last_analysis_date));
      const dnsVals = formatDnsRecordValues(attrs.last_dns_records, 5);
      if (dnsVals) {
        add('detailDnsValues', dnsVals);
      }
      if (attrs.total_votes && typeof attrs.total_votes === 'object') {
        const v = attrs.total_votes as Record<string, unknown>;
        const votes = `harmless ${Number(v.harmless) || 0} / malicious ${Number(v.malicious) || 0}`;
        add('detailVotes', votes);
      }
      const cert = formatHttpsCertSummary(attrs.last_https_certificate);
      if (cert) {
        add('detailHttpsCert', cert);
      }
      break;
    }
    case 'ip': {
      add('detailCountry', attrs.country);
      if (attrs.regional_internet_registry) {
        add('detailRir', attrs.regional_internet_registry);
      }
      if (attrs.asn !== undefined && attrs.asn !== null && attrs.asn !== '') {
        add('detailAsn', `AS${String(attrs.asn)}`);
      }
      add('detailAsOwner', attrs.as_owner);
      add('detailNetwork', attrs.network);
      add('detailLastAnalysis', formatVtUnix(attrs.last_analysis_date));
      if (attrs.total_votes && typeof attrs.total_votes === 'object') {
        const v = attrs.total_votes as Record<string, unknown>;
        add(
          'detailVotes',
          `harmless ${Number(v.harmless) || 0} / malicious ${Number(v.malicious) || 0}`,
        );
      }
      if (attrs.jarm) {
        add('detailJarm', truncateStr(attrs.jarm, 64));
      }
      const icert = formatHttpsCertSummary(attrs.last_https_certificate);
      if (icert) {
        add('detailHttpsCert', icert);
      }
      break;
    }
    case 'url': {
      add('detailFinalUrl', attrs.last_final_url);
      add('detailPageTitle', attrs.title);
      if (attrs.last_http_response_code != null && attrs.last_http_response_code !== '') {
        add('detailHttpStatus', String(attrs.last_http_response_code));
      }
      const rchain = formatRedirectChain(attrs.redirection_chain, 5);
      if (rchain) {
        add('detailRedirectChain', rchain);
      }
      add('detailLastAnalysis', formatVtUnix(attrs.last_analysis_date));
      const ucats = stringifyCategories(attrs.categories);
      if (ucats) {
        add('detailCategories', ucats);
      }
      break;
    }
    default:
      break;
  }
  return rows;
}
