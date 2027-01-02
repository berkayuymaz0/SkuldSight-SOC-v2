// CVE detayı: önce karar, neden ve düzeltilen sürüm; ayrıntılar kapalı bölümlerde.

import { pluralKey, t } from '@/i18n';
import {
  heimdalUrlFor, VULN_LEVEL_KEYS, vulnProduct, vulnSourceName, type VulnDetail, type VulnPocVerdict, type VulnVersions,
} from '@/shared/vulns';
import { evidenceLink, serverLink } from '@/shared/vulns/links';
import { buildVulnMessage, buildVulnTicket, formatCvss, formatEpss } from '@/shared/vulns/summary';
import { createUiIcon } from '@/shared/ui-icons';
import { copyToClipboard, showCopyToast } from '@/ui/popup/helpers';
import { logPopupError } from '@/ui/popup/helpers/safe-log';

import { button, el, externalLink, levelMark } from './dom';

const POC_LABELS: Record<Exclude<VulnPocVerdict, 'none'>, string> = {
  trusted: 'vulnPocTrusted', unclear: 'vulnPocUnclear', suspicious: 'vulnPocSuspicious', removed: 'vulnPocRemoved',
};

function section(title: string, ...children: (Node | null)[]): HTMLElement {
  return el('details', 'vuln-fold', el('summary', '', title, createUiIcon('chevron-down', 14)), el('div', 'vuln-fold-body', ...children));
}

function versionList(items: VulnVersions[]): HTMLElement {
  return el('ul', 'vuln-facts', ...items.map(({ product, versions }) =>
    el('li', '', el('span', 'vuln-fact-name', product), versions.length > 0 && el('span', 'vuln-versions', ...versions.map((version) => el('span', 'vuln-version', version))))));
}

function verdict(vuln: VulnDetail): HTMLElement {
  const label = el('p', 'vuln-verdict-label', t(VULN_LEVEL_KEYS[vuln.level]));
  const reason = vuln.otherSources
    ? t(pluralKey('vulnReasonMore', vuln.otherSources), { reason: vuln.reason, count: vuln.otherSources })
    : vuln.reason;
  const box = el('div', 'vuln-verdict', levelMark(vuln.level), el('div', 'vuln-verdict-text', label, reason && el('p', 'vuln-reason', reason)));
  box.dataset.level = String(vuln.level);
  return box;
}

function facts(vuln: VulnDetail): HTMLElement {
  const score = (name: string, value: string): HTMLElement => el('div', '', el('dt', '', name), el('dd', '', value));
  const scores = el('dl', 'vuln-scores',
    vuln.cvss !== null && score('CVSS', formatCvss(vuln.cvss)),
    vuln.epss !== null && score('EPSS', formatEpss(vuln.epss)),
    vuln.kev && score('CISA KEV', vuln.kev));
  const notes = [
    vuln.exposure === 'open' && t('vulnExposureOpen'), vuln.exposure === 'account' && t('vulnExposureAccount'),
    vuln.ransomware && t('vulnRansomware'), vuln.kevDue && t('vulnKevDueOn', { date: vuln.kevDue }),
    vuln.trending && t('vulnTrendingNow'), vuln.conflict && t('vulnConflict'),
  ].filter((note): note is string => !!note);
  return el('div', 'vuln-key-facts',
    scores.childElementCount > 0 && scores,
    notes.length > 0 && el('ul', 'vuln-notes', ...notes.map((note) => el('li', '', note))),
    el('div', 'vuln-fixed', el('h3', '', t('vulnFixedTitle')),
      vuln.fixed.length ? versionList(vuln.fixed) : el('p', 'vuln-empty', t('vulnFixedNone'))));
}

/** The name carries the link only when it leads to the source's own site. */
function sourceName({ source, url }: VulnDetail['evidence'][number]): Node[] {
  const link = evidenceLink(source, url);
  const name = vulnSourceName(source);
  if (link && !link.host) return [externalLink('vuln-fact-name', name, link.href)];
  return [el('span', 'vuln-fact-name', name), ...(link ? [externalLink('vuln-poc-link', link.host, link.href)] : [])];
}

function evidence(vuln: VulnDetail): HTMLElement | null {
  if (!vuln.evidence.length && !vuln.lowEvidence) return null;
  const count = new Set(vuln.evidence.map(({ source }) => source)).size;
  return section(t(pluralKey('vulnEvidenceTitle', count), { count }),
    el('ul', 'vuln-facts', ...vuln.evidence.map((item) => el('li', '',
      ...sourceName(item),
      el('span', 'vuln-fact-meta', [item.date, item.count > 1 ? t('vulnEvidenceCount', { count: item.count }) : ''].filter(Boolean).join(', ')),
      item.detail && el('span', 'vuln-fact-text', item.detail)))),
    vuln.lowEvidence > 0 ? el('p', 'vuln-empty', t(pluralKey('vulnEvidenceLow', vuln.lowEvidence), { count: vuln.lowEvidence })) : null);
}

function pocs(vuln: VulnDetail): HTMLElement | null {
  if (!vuln.pocs.length) return null;
  return section(t('vulnPocTitle', { count: vuln.pocs.length + vuln.morePocs }),
    el('p', 'vuln-empty', t('vulnPocWarning')),
    el('ul', 'vuln-facts', ...vuln.pocs.map((poc) => {
      const mark = poc.verdict === 'none' ? null : el('span', 'vuln-poc-verdict', t(POC_LABELS[poc.verdict]));
      if (mark) mark.dataset.verdict = poc.verdict;
      const link = serverLink(poc.url);
      return el('li', '', link ? externalLink('vuln-poc-link', link.text, link.href) : poc.url, mark);
    })),
    vuln.morePocs > 0 ? el('p', 'vuln-empty', t(pluralKey('vulnPocMore', vuln.morePocs), { count: vuln.morePocs })) : null);
}

function history(vuln: VulnDetail): HTMLElement | null {
  const rows: [string, string][] = vuln.events.map((event) => {
    const what = event.kind === 'trend' ? t('vulnTrending') : event.from === event.to ? event.kind : t('vulnLevelChange', event as unknown as Record<string, number>);
    return [event.at.slice(0, 10), [what, event.source ? vulnSourceName(event.source) : ''].filter(Boolean).join(', ')];
  });
  if (vuln.kev) rows.push([vuln.kev, t('vulnEnteredKev')]);
  if (vuln.published) rows.push([vuln.published, t('vulnHistoryPublished')]);
  rows.sort((a, b) => b[0].localeCompare(a[0]));
  return rows.length ? section(t('vulnHistoryTitle'),
    el('ul', 'vuln-facts vuln-history', ...rows.map(([day, what]) => el('li', '', el('span', 'vuln-fact-meta', day), el('span', '', what))))) : null;
}

function copyControls(vuln: VulnDetail): { action: HTMLElement; menu: HTMLElement } {
  const copy = (build: typeof buildVulnMessage): void => {
    copyToClipboard(build(vuln, t)).then(() => showCopyToast(t('vulnCopied')), (err) => {
      logPopupError('vulns:copy', err);
      showCopyToast(t('copySummaryFailed'));
    });
    toggle(false);
  };
  const option = (label: string, hint: string, build: typeof buildVulnMessage): HTMLElement => {
    const node = button('siem-platform summary-profile', el('span', '', t(label)), () => copy(build));
    node.append(el('span', 'summary-profile-hint', t(hint)));
    return node;
  };
  const menu = el('div', 'siem-menu siem-platforms',
    option('vulnCopyMessage', 'vulnCopyMessageHint', buildVulnMessage), option('vulnCopyTicket', 'vulnCopyTicketHint', buildVulnTicket));
  menu.id = 'vuln-copy-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', t('vulnCopyMenu'));
  const arrow = button('btn btn-secondary btn-small siem-arrow', createUiIcon('chevron-up', 14), () => toggle(menu.hidden !== false));
  arrow.setAttribute('aria-label', t('vulnCopyMenu'));
  arrow.setAttribute('aria-controls', menu.id);
  const toggle = (open: boolean): void => {
    menu.hidden = !open;
    arrow.setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector('button')?.focus();
  };
  arrow.setAttribute('aria-expanded', 'false');
  return { menu, action: el('div', 'siem-action vuln-copy', button('btn btn-secondary btn-small', t('vulnCopy'), () => copy(buildVulnMessage)), arrow) };
}

export function renderDetail(vuln: VulnDetail, followed: boolean, onFollow: (on: boolean) => void): Node[] {
  const { action, menu } = copyControls(vuln);
  const follow = button(`btn btn-small ${followed ? 'btn-secondary' : 'btn-primary'}`, t(followed ? 'vulnUnfollow' : 'vulnFollow'), () => onFollow(!followed));
  follow.setAttribute('aria-pressed', String(followed));
  if (followed) follow.title = t('vulnUnfollowHint');
  const product = vulnProduct(vuln);
  return [
    el('header', 'vuln-head', el('h2', 'vuln-cve', vuln.cve), product && el('p', 'vuln-product', product), vuln.title && el('p', 'vuln-title', vuln.title)),
    verdict(vuln),
    facts(vuln),
    el('div', 'vuln-folds', ...[
      vuln.affected.length ? section(t('vulnAffectedTitle'), versionList(vuln.affected),
        vuln.moreAffected ? el('p', 'vuln-empty', t(pluralKey('vulnMoreProducts', vuln.moreAffected), { count: vuln.moreAffected })) : null) : null,
      evidence(vuln), pocs(vuln), history(vuln),
      vuln.description ? section(t('vulnDescriptionTitle'), el('p', 'vuln-description', vuln.description)) : null,
    ]),
    el('footer', 'vuln-actions', el('div', 'vuln-actions-row', follow, action, externalLink('linkish vuln-site-link', t('vulnOpenSite'), heimdalUrlFor(vuln.cve))), menu),
  ];
}
