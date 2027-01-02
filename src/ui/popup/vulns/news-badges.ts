// Haberlerde geçen CVE'lerin Heimdal seviyesi. Haberler sekmesinde kendiliğinden sorulan tek şey budur.

import { t } from '@/i18n';
import type { GetVulnLevelsResponse } from '@/messaging/protocol';
import { findCves, MAX_VULN_LEVELS, type VulnLevel } from '@/shared/vulns';
import type { NewsRow } from '@/ui/popup/feeds/news';
import { sendToBackground } from '@/ui/popup/helpers';
import { logPopupError } from '@/ui/popup/helpers/safe-log';
import { popupState } from '@/ui/popup/state';

import { button, el, levelMark } from './dom';
import { showVulnTab } from './show';

/** The rest of a long list, such as a monthly patch round, is in the article. */
const MAX_BADGES = 3;
const ASK_AGAIN_MS = 10 * 60_000;

const levels = new Map<string, VulnLevel>();
let asked = { cves: '', at: 0 };
let latest: NewsRow[] = [];
let latestFeed: string[] = [];

function paint({ row, text }: NewsRow): void {
  row.querySelector('.news-item-cves')?.remove();
  const known = findCves(text)
    .flatMap((cve) => (levels.has(cve) ? [{ cve, level: levels.get(cve)! }] : []))
    .sort((a, b) => b.level - a.level);
  if (!known.length) return;
  const badges = known.slice(0, MAX_BADGES).map(({ cve, level }) => {
    const badge = button('news-item-cve', levelMark(level), () => showVulnTab(cve));
    badge.append(cve);
    badge.title = t('cveBadgeButtonTitle', { cve });
    return badge;
  });
  const more = known.length - badges.length;
  row.append(el('div', 'news-item-cves', ...badges, more > 0 && el('span', '', t('vulnNewsMore', { count: more }))));
}

/** `feed`: every item of the feed, so a filter or a search never causes further requests. */
export async function paintNewsBadges(rows: NewsRow[], feed: string[]): Promise<void> {
  latest = rows;
  latestFeed = feed;
  const cves = [...new Set(feed.flatMap(findCves))].slice(0, MAX_VULN_LEVELS);
  rows.forEach(paint);
  const key = cves.join();
  // Opening the News tab draws the list again and asks then.
  if (popupState.activeTab !== 'news' || !cves.length || (asked.cves === key && Date.now() - asked.at < ASK_AGAIN_MS)) return;
  asked = { cves: key, at: Date.now() };
  try {
    const answer = await sendToBackground<GetVulnLevelsResponse | undefined>('GET_VULN_LEVELS', { cves });
    if (!answer?.ok) {
      asked = { cves: '', at: 0 };
      if (answer?.code === 'disabled') levels.clear();
    } else {
      levels.clear();
      for (const { cve, level } of answer.vulns) levels.set(cve, level);
    }
  } catch (err) {
    asked = { cves: '', at: 0 };
    logPopupError('news:cveLevels', err);
  }
  // The list may have been drawn again meanwhile.
  latest.forEach(paint);
}

/** Heimdal was started or turned off: the badges on screen follow at once. */
export function refreshNewsBadges(): Promise<void> {
  levels.clear();
  asked = { cves: '', at: 0 };
  return paintNewsBadges(latest, latestFeed);
}

export function resetNewsBadgesForTests(): void {
  levels.clear();
  latest = [];
  latestFeed = [];
  asked = { cves: '', at: 0 };
}
