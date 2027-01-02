// Heimdal'dan gelen push'u gelen kutusuna yazar ve bildirim olarak gösterir.

import { z } from 'zod';

import { showVulnNotification } from '@/services/notifications';
import { logBackgroundError } from '@/shared/log-background-error';
import { findCves, isCve, vulnProduct, type VulnLevel } from '@/shared/vulns';

import { fetchVulnEvents, forgetVulnDetail } from './client';
import { addInboxEntries, type NewVulnEntry } from './inbox';
import { getVulnPrefs } from './store';
import { noteWatched } from './watch';

/** The address in the payload is not read: a click always opens the extension's own tab. */
const payloadSchema = z.object({
  title: z.string().trim().min(1).max(300),
  body: z.string().max(2_000).catch(''),
  tag: z.string().max(120).catch(''),
  timestamp: z.number().positive().nullish().catch(null),
  urgent: z.boolean().catch(false),
});
type Payload = z.output<typeof payloadSchema>;

/** One server round; older events had pushes of their own. */
const ROUND_MS = 2 * 60 * 60_000;
const REASON = /^Neden:\s*/;

const levelIn = (text: string): VulnLevel | null => {
  const match = /\bE([0-3])\b/.exec(text);
  return match ? (Number(match[1]) as VulnLevel) : null;
};

function isSummary({ tag, title }: Payload): boolean {
  // "(+3 zafiyet)": the server could not build the full texts and named one CVE for all.
  return /summary/.test(tag) || /\(\+\d+/.test(title);
}

function singleEntry(payload: Payload): NewVulnEntry | null {
  const trend = payload.tag.startsWith('trend-');
  const cve = payload.tag.replace(/^trend-/, '');
  if (!isCve(cve)) return null;
  const lines = payload.body.split('\n').map((line) => line.trim()).filter(Boolean);
  const rest = lines.filter((line) => !REASON.test(line));
  // The trending text starts with "E1 Public PoC · Vendor · Product".
  const first = trend ? (rest[0] ?? '').replace(/^E[0-3][^·]*(?:·\s*)?/, '') : (rest[0] ?? '');
  return {
    cve, kind: trend ? 'trend' : 'level', level: levelIn(payload.title) ?? levelIn(payload.body), from: null,
    title: rest.length > 1 ? rest.at(-1)! : '', product: first,
    reason: (lines.find((line) => REASON.test(line)) ?? '').replace(REASON, ''),
    at: payload.timestamp ?? Date.now(),
  };
}

/** More than three changes arrive as one push that names five at most; the event list has the rest. */
async function summaryEntries(payload: Payload): Promise<NewVulnEntry[]> {
  const kind = payload.tag.includes('trend') ? 'trend' : 'level';
  const until = payload.timestamp ?? Date.now();
  try {
    const { minLevel } = await getVulnPrefs();
    const events = await fetchVulnEvents();
    const matching = events.filter((event) =>
      event.kind === kind && event.at <= until + 1_000 && event.at > until - ROUND_MS &&
      (kind === 'trend' || (event.level >= minLevel && event.level > event.from)));
    if (matching.length) {
      return matching.map((event) => ({
        cve: event.cve, kind, level: event.level, from: kind === 'level' ? event.from : null,
        title: event.title, product: vulnProduct(event), reason: '', at: event.at,
      }));
    }
  } catch (error) {
    logBackgroundError('vulns:events', error);
  }
  return findCves(`${payload.title} ${payload.body}`).map((cve) => ({
    cve, kind, level: null, from: null, title: '', product: '', reason: '', at: until,
  }));
}

export async function handleVulnPush(raw: unknown): Promise<void> {
  const parsed = payloadSchema.safeParse(raw);
  // Can still arrive shortly after Heimdal was turned off.
  if (!parsed.success || !(await getVulnPrefs()).enabled) return;
  const payload = parsed.data;
  const show = (cve = ''): Promise<void> =>
    showVulnNotification(payload.title, payload.body, { cve, keep: payload.urgent, at: payload.timestamp ?? undefined });

  if (isSummary(payload)) {
    // Shown first: the event list may take seconds, and the worker may be stopped.
    await show();
    const entries = await summaryEntries(payload);
    await addInboxEntries(entries);
    for (const { cve, kind, level } of entries) {
      forgetVulnDetail(cve);
      if (kind === 'level' && level !== null) await noteWatched(cve, { level });
    }
    return;
  }
  const entry = singleEntry(payload);
  if (!entry) {
    await show();
    return;
  }
  forgetVulnDetail(entry.cve);
  if (entry.kind === 'level' && entry.level !== null) await noteWatched(entry.cve, { level: entry.level });
  // The hourly check may have reported it already.
  if ((await addInboxEntries([entry])).length) await show(entry.cve);
}
