// The public IP Intel page and /open have different risk models. Read the
// labelled fields of the address summary only. Never mount the remote document.
import { integrationRequest } from '@/services/integrations/http';
import { stripHtmlToPlainText } from '@/services/feeds/news/html-text';
import type { Layer3IntelResult } from '@/shared/integrations/keyless';

const reportUrl = (ip: string): string => `https://layer3intel.com/context/${encodeURIComponent(ip)}`;

export function parseLayer3Report(html: string, ip: string): Partial<Layer3IntelResult> | null {
  if (!html || html.length > 1_000_000) return null;
  const canonical = html.match(/<link\b[^>]*\brel="canonical"[^>]*>/i)?.[0];
  if (canonical?.match(/\bhref="([^"]+)"/i)?.[1] !== reportUrl(ip)) return null;
  const start = html.indexOf('<main');
  const end = html.indexOf('</main>', start);
  if (start < 0 || end <= start) return null;
  const body = html.slice(start, end).split('id="activity"')[0]!.slice(0, 40_000);
  const fields = new Map<string, string>();
  for (const pair of body.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi)) {
    const name = stripHtmlToPlainText(pair[1]!);
    if (!fields.has(name)) fields.set(name, pair[2]!);
  }
  const risk = stripHtmlToPlainText(fields.get('Risk') ?? '');
  const match = /^(\d{1,3})\s*\/\s*100\s*·\s*([^·]+?)(?:\s+live residential-proxy score)?$/i.exec(risk);
  if (!match || Number(match[1]) > 100 || !fields.has('Type')) return null;
  const reportScore = Number(match[1]);
  const reportLabel = match[2]!.trim().slice(0, 90);
  const proxy = /^(Active|Former) residential proxy exit$/i.exec(reportLabel);
  const activity = fields.get('Proxy exit') ?? fields.get('Proxy activity') ?? '';
  const [summary, pools] = Array.from(activity.matchAll(/<div\b[^>]*>([\s\S]*?)<\/div>/gi),
    part => stripHtmlToPlainText(part[1]!));
  const line = summary || stripHtmlToPlainText(activity);
  const days = /\b(\d{1,2}) of 30 days\b/.exec(line);
  const observations = /\b([\d,]+) observations?\b/.exec(line);
  const total = Number(observations?.[1]?.replace(/,/g, ''));
  const date = /Data as of ([A-Za-z]{3,9} \d{1,2}, \d{4})/.exec(stripHtmlToPlainText(body.slice(0, 5000)));
  return {
    reportScore, reportLabel,
    ...(proxy && { residentialProxy: proxy[1]!.toLowerCase() === 'active', proxyScore: reportScore }),
    activity: line.split('·')[0]!.trim().slice(0, 100),
    ...(days && Number(days[1]) <= 30 && { daysSeen30: Number(days[1]) }),
    ...(Number.isSafeInteger(total) && { observations: total }),
    providers: (pools ?? '').split('·')[0]!.trim().slice(0, 180),
    reportDate: date?.[1] ?? '',
  };
}

export async function lookupLayer3Report(ip: string, signal?: AbortSignal): Promise<Partial<Layer3IntelResult> | null> {
  try {
    const response = await integrationRequest({
      id: 'layer3intel', url: reportUrl(ip), headers: { Accept: 'text/html' },
      signal, responseType: 'html', redirect: 'error', timeoutMs: 4_000,
      retry: false, trackHealth: false, rateLimitToCaller: true,
    });
    if (response.status !== 200 || !response.ok) return null;
    return parseLayer3Report(response.text, ip);
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}
