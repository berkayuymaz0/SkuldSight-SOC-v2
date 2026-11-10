// Peer rapor linkleri — footer yalnız Copy; seçili peer detayında rapor.

import { t } from '@/i18n';
import {
  USOM_ADDRESS_PORTAL_URL,
  usomAddressDetailUrl,
} from '@/shared/feeds/usom-address';
import { sanitizeUrlscanResultUrl } from '@/shared/integrations/urlscan';
import {
  resolveAbuseDetail,
  resolvePeerDetail,
  resolveUsomDetail,
  resolveVtUiField,
} from '@/shared/scan/peer-slot-read';
import { ABUSE_DOMINANT_PEER_SCORE } from '@/shared/threat-level';
import { applySafeExternalLink, clearElement } from '@/ui/popup/helpers';
import { dom } from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';

export { sanitizeUrlscanResultUrl } from '@/shared/integrations/urlscan';

function sanitizeVtPermalink(rawUrl: string): string {
  const href = String(rawUrl || '').trim();
  if (!href) {
    return '#';
  }
  try {
    const parsed = new URL(href);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'www.virustotal.com') {
      return '#';
    }
    return parsed.href;
  } catch {
    return '#';
  }
}

function resolveVtPermalinkHref(payload: ScanResultPayload): string {
  return sanitizeVtPermalink(resolveVtUiField<string>(payload, 'permalink') || '');
}

export type FootLink = {
  id: string;
  peer: 'vt' | 'abuse' | 'urlscan' | 'usom';
  href: string;
  label: string;
};

function sanitizeAbuseReportUrl(rawUrl: unknown): string {
  const href = String(rawUrl ?? '').trim();
  if (!href) {
    return '';
  }
  try {
    const parsed = new URL(href);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'www.abuseipdb.com') {
      return '';
    }
    if (!parsed.pathname.startsWith('/check/')) {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

function sanitizeUsomUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'siberguvenlik.gov.tr') {
      return '';
    }
    if (!parsed.pathname.startsWith('/zararli-baglantilar')) {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

function makeFootLink(link: FootLink, primary: boolean): HTMLAnchorElement {
  const a = document.createElement('a');
  a.id = link.id;
  a.className = `result-foot-link ${primary ? 'result-foot-link--primary' : 'result-foot-link--secondary'}`;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  applySafeExternalLink(a, link.href);
  a.textContent = link.label;
  return a;
}

/** Open-policy sırası ile aynı: USOM listed → URLScan malicious → Abuse≥25 → VT. */
function dominantPeerForFooter(
  usom: ReturnType<typeof resolveUsomDetail>,
  urlscan: ReturnType<typeof resolvePeerDetail>,
  abuse: ReturnType<typeof resolveAbuseDetail>,
  vtHref: string,
): 'vt' | 'abuse' | 'urlscan' | 'usom' | null {
  if (usom?.ok === true && usom.listed === true) {
    return 'usom';
  }
  if (urlscan?.ok === true && urlscan.classification === 'malicious') {
    return 'urlscan';
  }
  const score = abuse?.ok === true && abuse.score != null ? Number(abuse.score) : NaN;
  if (Number.isFinite(score) && score >= ABUSE_DOMINANT_PEER_SCORE) {
    return 'abuse';
  }
  if (vtHref && vtHref !== '#') {
    return 'vt';
  }
  return null;
}

/** Pure link list (presentation/peerSlots dual-read). */
export function collectFootLinks(payload: ScanResultPayload): FootLink[] {
  const out: FootLink[] = [];

  const vtHref = resolveVtPermalinkHref(payload);
  const reportLabel = t('resultOpenReport');

  if (vtHref && vtHref !== '#') {
    out.push({
      id: 'result-link',
      peer: 'vt',
      href: vtHref,
      label: reportLabel,
    });
  }

  const abuse = resolveAbuseDetail(payload);
  const abuseHref =
    abuse?.ok === true && abuse.abuseLink ? sanitizeAbuseReportUrl(abuse.abuseLink) : '';
  if (abuseHref) {
    out.push({
      id: 'result-link-abuse',
      peer: 'abuse',
      href: abuseHref,
      label: reportLabel,
    });
  }

  const usom = resolveUsomDetail(payload);
  if (usom && usom.ok === true) {
    const match = usom.match as { id?: unknown } | undefined;
    const matchId = match?.id != null ? Number(match.id) : 0;
    const detailUrl = matchId > 0 ? usomAddressDetailUrl(matchId) : '';
    const usomHref = sanitizeUsomUrl(detailUrl || USOM_ADDRESS_PORTAL_URL);
    if (usomHref) {
      out.push({
        id: 'result-link-usom',
        peer: 'usom',
        href: usomHref,
        label: reportLabel,
      });
    }
  }

  const urlscan = resolvePeerDetail(payload, 'urlscan');
  const latest =
    urlscan?.latest && typeof urlscan.latest === 'object'
      ? (urlscan.latest as Record<string, unknown>)
      : undefined;
  const urlscanHref =
    urlscan?.ok === true ? sanitizeUrlscanResultUrl(latest?.resultUrl) : '';
  if (urlscanHref) {
    out.push({
      id: 'result-link-urlscan',
      peer: 'urlscan',
      href: urlscanHref,
      label: reportLabel,
    });
  }

  const dominant = dominantPeerForFooter(usom, urlscan, abuse, vtHref);
  if (dominant) {
    out.sort((a, b) => {
      if (a.peer === dominant) return -1;
      if (b.peer === dominant) return 1;
      return 0;
    });
  }
  return out;
}

/** Kart footer yalnız global Copy summary tutar; peer rapor linki detay panelinde. */
export function syncResultFooterLinks(_payload: ScanResultPayload): void {
  dom.resultLink = null;
}

/** Seçili peer için detay paneli rapor linki. */
export function syncSelectedPeerReportLink(
  payload: ScanResultPayload,
  peerId: string,
  host: HTMLElement,
): void {
  clearElement(host);
  const link = collectFootLinks(payload).find((l) => l.peer === peerId);
  if (!link) {
    host.hidden = true;
    return;
  }
  host.hidden = false;
  host.appendChild(makeFootLink(link, true));
}
