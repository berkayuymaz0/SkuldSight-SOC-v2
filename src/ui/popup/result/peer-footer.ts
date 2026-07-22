// Footer peer report linkleri (VT / Abuse / USOM) — dinamik action bar.

import { t } from '@/i18n';
import {
  USOM_ADDRESS_PORTAL_URL,
  usomAddressDetailUrl,
} from '@/shared/feeds/usom-address';
import {
  resolveAbuseDetail,
  resolveUsomDetail,
  resolveVtUiField,
} from '@/shared/scan/peer-slot-read';
import { ABUSE_DOMINANT_PEER_SCORE } from '@/shared/threat-level';
import { applySafeExternalLink } from '@/ui/popup/helpers';
import { dom } from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';
import { sanitizeVtPermalink } from './threat';

function resolveVtPermalinkHref(payload: ScanResultPayload): string {
  return sanitizeVtPermalink(resolveVtUiField<string>(payload, 'permalink') || '');
}

type FootLink = {
  id: string;
  peer: 'vt' | 'abuse' | 'usom';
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

function makeSep(): HTMLSpanElement {
  const sep = document.createElement('span');
  sep.className = 'result-actions-sep';
  sep.setAttribute('aria-hidden', 'true');
  sep.textContent = '·';
  return sep;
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

/** Open-policy sırası ile aynı: USOM listed → Abuse≥25 → VT. */
function dominantPeerForFooter(
  usom: ReturnType<typeof resolveUsomDetail>,
  abuse: ReturnType<typeof resolveAbuseDetail>,
  vtHref: string,
): 'vt' | 'abuse' | 'usom' | null {
  if (usom?.ok === true && usom.listed === true) {
    return 'usom';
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

/** Pure link list for footer + unit tests (presentation/peerSlots dual-read). */
export function collectFootLinks(payload: ScanResultPayload): FootLink[] {
  const out: FootLink[] = [];

  const vtHref = resolveVtPermalinkHref(payload);
  if (vtHref && vtHref !== '#') {
    out.push({
      id: 'result-link',
      peer: 'vt',
      href: vtHref,
      label: t('openReportShort'),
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
      label: t('panelAbuseOpenShort'),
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
        label: t('usomOpenShort'),
      });
    }
  }

  const dominant = dominantPeerForFooter(usom, abuse, vtHref);
  if (dominant) {
    out.sort((a, b) => {
      if (a.peer === dominant) return -1;
      if (b.peer === dominant) return 1;
      return 0;
    });
  }
  return out;
}

/** VT + varsa Abuse/USOM footer linklerini yeniden kurar; ayraçları koşullu basar. */
export function syncResultFooterLinks(payload: ScanResultPayload): void {
  const host = dom.resultFootLinks;
  const copyBtn = dom.btnCopySummary;
  if (!host || !copyBtn) {
    return;
  }

  for (const el of [...host.children]) {
    if (el !== copyBtn) {
      el.remove();
    }
  }

  // Eski static #result-link DOM ref'ini temizle; yeniden oluşturulacak.
  if (dom.resultLink && !host.contains(dom.resultLink)) {
    dom.resultLink = null;
  }

  const links = collectFootLinks(payload);
  const frag = document.createDocumentFragment();
  links.forEach((link, index) => {
    if (index > 0) {
      frag.appendChild(makeSep());
    }
    const a = makeFootLink(link, index === 0);
    if (link.id === 'result-link') {
      dom.resultLink = a;
    }
    frag.appendChild(a);
  });
  if (links.length > 0) {
    frag.appendChild(makeSep());
  }
  host.insertBefore(frag, copyBtn);
}
