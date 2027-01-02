// Gelen kutusu, takip listesi ve arama sonuçları.

import { pluralKey, t } from '@/i18n';
import { HEIMDAL_ORIGIN, heimdalUrlFor, vulnProduct, type VulnBrief, type VulnInboxEntry, type VulnLevel, type VulnState } from '@/shared/vulns';
import { formatNewsDate, formatNewsDateRelative, formatNewsDateShort } from '@/ui/popup/feeds/shared';

import { button, el, externalLink, levelMark } from './dom';

export interface ListActions {
  open: (cve: string) => void;
  markRead: () => void;
}

interface Row {
  cve: string;
  level: VulnLevel | null;
  lines: string[];
  at?: number;
  unread?: boolean;
}

function renderRow(row: Row, open: ListActions['open']): HTMLElement {
  const head = el('span', 'vuln-row-head', el('span', 'vuln-row-cve', row.cve));
  if (row.unread) head.append(el('span', 'sr-only', t('vulnUnread')));
  if (row.at) {
    const time = el('time', 'vuln-row-time', formatNewsDateRelative(row.at) || formatNewsDateShort(row.at));
    time.title = formatNewsDate(row.at);
    head.append(time);
  }
  const body = el('span', 'vuln-row-body', head);
  body.append(...row.lines.filter(Boolean).map((line, i) => el('span', i === 0 ? 'vuln-row-line is-main' : 'vuln-row-line', line)));
  const node = button('vuln-row', body, () => open(row.cve));
  // The gauge has its own column, so a list can be read by level alone.
  node.prepend(row.level === null ? el('span', 'vuln-level') : levelMark(row.level));
  return el('li', row.unread ? 'is-unread' : '', node);
}

const list = (rows: Row[], actions: ListActions): HTMLElement => el('ul', 'vuln-list', ...rows.map((row) => renderRow(row, actions.open)));

function whatHappened(entry: VulnInboxEntry): string {
  if (entry.kind === 'trend') return `🔥 ${t('vulnTrending')}`;
  if (entry.kind === 'kev') return t('vulnEnteredKev');
  if (entry.kind === 'kevDue') return t('vulnKevDueOn', { date: entry.due ?? '' });
  const change = entry.from !== null && entry.level !== null ? t('vulnLevelChange', { from: entry.from, to: entry.level }) : '';
  return [change, entry.reason].filter(Boolean).join(', ') || entry.title;
}

const inboxRow = (entry: VulnInboxEntry): Row => ({
  cve: entry.cve, level: entry.level, at: entry.at, unread: !entry.read, lines: [entry.product || entry.title, whatHappened(entry)],
});

const sectionHead = (title: string, action: Node | null = null): HTMLElement =>
  el('div', 'vuln-section-head', el('h2', 'vuln-section-title', title), action);

export function renderHome(state: VulnState, actions: ListActions): Node[] {
  const unread = state.inbox.filter(({ read }) => !read);
  const seen = state.inbox.filter(({ read }) => read);
  const nodes: Node[] = [
    sectionHead(t('vulnInboxTitle', { count: unread.length }), unread.length > 0 && button('linkish', t('vulnInboxMarkRead'), actions.markRead) || null),
  ];
  if (unread.length) nodes.push(list(unread.map(inboxRow), actions));
  if (!state.inbox.length) {
    nodes.push(el('p', 'vuln-empty', t(state.prefs.minLevel === 0 ? 'vulnInboxEmptyOff' : 'vulnInboxEmpty')));
  }
  nodes.push(sectionHead(t('vulnWatchTitle', { count: state.watch.length })));
  nodes.push(state.watch.length
    ? list(state.watch.map(({ cve, level, product, title, kev }) => ({
      cve, level, lines: [product || title, kev && t('vulnKevSince', { date: kev })],
    })), actions)
    : el('p', 'vuln-empty', t('vulnWatchEmpty')));
  if (seen.length) nodes.push(sectionHead(t('vulnInboxSeen')), list(seen.map(inboxRow), actions));
  nodes.push(el('p', 'vuln-foot', externalLink('linkish', t('vulnFullList'), heimdalUrlFor())));
  return nodes;
}

export function renderResults(query: string, total: number, items: VulnBrief[], actions: ListActions): Node[] {
  if (!items.length) return [el('p', 'vuln-empty', t('vulnSearchNone', { query }))];
  const onSite = `${HEIMDAL_ORIGIN}/?${new URLSearchParams({ q: query, levels: '3,2,1,0', sort: 'level' }).toString()}`;
  const count = total > items.length
    ? t('vulnSearchFirst', { shown: items.length, count: total })
    : t(pluralKey('vulnSearchCount', total), { count: total });
  return [
    sectionHead(count, externalLink('linkish', t('vulnSearchOnSite'), onSite)),
    list(items.map((item) => ({ cve: item.cve, level: item.level, lines: [vulnProduct(item), item.title] })), actions),
  ];
}
