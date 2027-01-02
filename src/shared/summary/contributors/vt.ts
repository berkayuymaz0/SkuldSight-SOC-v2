// VT summary contributor — detections, reputation, context, details allowlist, mitre, sandbox.

import {
  resolveVtDetails,
  resolveVtStats,
  resolveVtUiField,
} from '@/shared/scan/peer-slot-read';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';
import {
  formatDetailRowValue,
  formatReputationSummary,
  type TranslateFn,
} from '../fields';
import { localizedIocKind } from '../fields';
import type { CopySummaryProfileId } from '../types';
import type { PeerFactSlice, SummaryPayloadLike, SummarySectionDef } from '../types';
import type { SummaryContributor } from './registry';
import { engineTotals } from '../engine-totals';

const VT_KINDS = new Set<string>(['ip', 'domain', 'url', 'file']);

const DETAIL_ALLOWLIST: Record<string, string[]> = {
  ip: ['detailCountry', 'detailAsn', 'detailAsOwner', 'detailNetwork', 'detailRir'],
  domain: ['detailRegistrar', 'detailCreationDate', 'detailCategories'],
  url: ['detailFinalUrl', 'detailHttpStatus', 'detailRedirectChain', 'detailPageTitle'],
  file: [
    'detailFileName',
    'detailFileType',
    'detailFileSize',
    'detailSha256',
    'detailMd5',
    'detailSha1',
    'detailSignatureStatus',
  ],
};

const SECTIONS: SummarySectionDef[] = [
  {
    id: 'vt.detections',
    group: 'sources',
    labelKey: 'optCopySectionVtDetections',
    appliesTo: ['ip', 'domain', 'url', 'file'],
    defaultOn: { triage: true, report: true },
  },
  {
    id: 'vt.reputation',
    group: 'sources',
    labelKey: 'optCopySectionVtReputation',
    appliesTo: ['ip', 'domain', 'url', 'file'],
    defaultOn: { triage: false, report: true },
  },
  {
    id: 'vt.context',
    group: 'context',
    labelKey: 'optCopySectionVtContext',
    appliesTo: ['ip', 'domain', 'url', 'file'],
    defaultOn: { triage: false, report: true },
  },
  {
    id: 'vt.details',
    group: 'artifacts',
    labelKey: 'optCopySectionVtDetails',
    appliesTo: ['ip', 'domain', 'url', 'file'],
    defaultOn: { triage: false, report: true },
  },
  {
    id: 'vt.whois',
    group: 'artifacts',
    labelKey: 'optCopySectionVtWhois',
    appliesTo: ['domain'],
    defaultOn: { triage: false, report: true },
  },
  {
    id: 'vt.engines',
    group: 'artifacts',
    labelKey: 'optCopySectionVtEngines',
    appliesTo: ['ip', 'domain', 'url', 'file'],
    defaultOn: { triage: false, report: true },
  },
  {
    id: 'vt.mitre',
    group: 'artifacts',
    labelKey: 'optCopySectionVtMitre',
    appliesTo: ['file'],
    defaultOn: { triage: false, report: true },
  },
  {
    id: 'vt.sandbox',
    group: 'artifacts',
    labelKey: 'optCopySectionVtSandbox',
    appliesTo: ['file'],
    defaultOn: { triage: false, report: true },
  },
];

function contribute(payload: SummaryPayloadLike): PeerFactSlice {
  const status = peerSlotStatus(payload, 'vt');
  if (status === 'disabled' || status === 'skipped') {
    return { status };
  }
  if (status === 'error') {
    return { status: 'error', error: 'vt_error' };
  }
  if (status === 'pending' || isPeerPending(payload, 'vt')) {
    return { status: 'pending' };
  }
  if (status !== 'ok' && payload.vtUnavailable) {
    return { status: 'disabled' };
  }
  if (resolveVtUiField(payload, 'vtNotFound') === true) {
    return {
      status: 'ok',
      data: {
        notFound: true,
        kind: String(resolveVtUiField(payload, 'vtNotFoundKind') || payload.iocKind || ''),
      },
    };
  }
  const stats = resolveVtStats(payload) || payload.stats || {};
  const totals = engineTotals(stats);
  const ratio = totals.sum > 0 ? `${totals.detected}/${totals.sum}` : '';

  const detailMap: Record<string, string> = {};
  const allow = DETAIL_ALLOWLIST[String(payload.iocKind || '')] || [];
  let whois = '';
  const detailRows = resolveVtDetails(payload) || payload.details;
  if (Array.isArray(detailRows)) {
    for (const row of detailRows) {
      if (!row?.id || row.value == null) continue;
      const raw = String(row.value).trim();
      if (!raw) continue;
      if (row.id === 'detailWhois') {
        whois = raw.length > 200 ? `${raw.slice(0, 200)}…` : raw;
        continue;
      }
      if (allow.includes(row.id)) {
        detailMap[row.id] = raw;
      }
    }
  }

  const engineBreakdown = resolveVtUiField<{
    engines?: Array<{ engine?: string; category?: string; result?: string }>;
  }>(payload, 'engineBreakdown');
  const engines = (engineBreakdown?.engines || payload.engineBreakdown?.engines || [])
    .map((row) => {
      const name = row?.engine ? String(row.engine).trim() : '';
      if (!name) return '';
      const cat = row?.category ? String(row.category).trim() : '';
      return cat ? `${name} (${cat})` : name;
    })
    .filter(Boolean)
    .slice(0, 8);

  const tc =
    resolveVtUiField<{
      suggestedLabel?: string;
      popularNames?: Array<{ value?: string }>;
      distinctLabels?: Array<{ label?: string; count?: number }>;
    }>(payload, 'threatContext') || payload.threatContext;
  const hero = resolveVtUiField<{ tagChips?: Array<{ value?: string }> }>(payload, 'hero');
  const tags = (hero?.tagChips || payload.hero?.tagChips || [])
    .map((c) => (c?.value ? String(c.value).trim() : ''))
    .filter(Boolean)
    .slice(0, 12);
  const popularNames = (tc?.popularNames || [])
    .map((x) => (x?.value ? String(x.value).trim() : ''))
    .filter(Boolean)
    .slice(0, 6);
  const distinctLabels = (tc?.distinctLabels || [])
    .map((x) => {
      if (!x?.label) return '';
      const lbl = String(x.label).trim();
      const cnt = Number(x.count) || 0;
      return cnt > 1 ? `${lbl} (${cnt})` : lbl;
    })
    .filter(Boolean)
    .slice(0, 8);

  const sandboxVerdicts =
    resolveVtUiField<
      Array<{ name?: string; category?: string; malwareNames?: string[] }>
    >(payload, 'sandboxVerdicts') || payload.sandboxVerdicts;
  const sandbox = (sandboxVerdicts || [])
    .slice(0, 3)
    .map((sv) => {
      const name = String(sv.name || '').trim();
      const cat = String(sv.category || '').trim();
      const malw = (sv.malwareNames || []).slice(0, 2).join(', ');
      return [name, cat, malw].filter(Boolean).join(' · ');
    })
    .filter(Boolean);

  const mitre = resolveVtUiField<{ ids?: string[] }>(payload, 'mitreTechniques');

  return {
    status: status || 'ok',
    data: {
      mal: totals.mal,
      susp: totals.susp,
      und: totals.und,
      harm: totals.harmless,
      sum: totals.sum,
      ratio,
      reputation: resolveVtUiField(payload, 'reputation') ?? payload.reputation,
      suggestedLabel: tc?.suggestedLabel ? String(tc.suggestedLabel).trim() : '',
      tags,
      popularNames,
      distinctLabels,
      details: detailMap,
      whois,
      engines,
      mitreIds: mitre?.ids?.slice(0, 12) || payload.mitreTechniques?.ids?.slice(0, 12) || [],
      sandbox,
    },
  };
}

function renderSection(
  sectionId: string,
  slice: PeerFactSlice,
  t: TranslateFn,
  payload: SummaryPayloadLike,
  ctx: { profile: CopySummaryProfileId },
): string[] {
  if (slice.status === 'disabled' || slice.status === 'skipped' || slice.status === 'error') {
    return [];
  }
  if (slice.status === 'pending' || !slice.data) {
    return [];
  }
  const d = slice.data;
  const lines: string[] = [];
  const kind = String(payload.iocKind || '');

  if (sectionId === 'vt.detections') {
    if (d.notFound) {
      lines.push(t('resultVtNotFound', { kind: localizedIocKind(String(d.kind || payload.iocKind || ''), t) }));
      return lines;
    }
    if (Number(d.sum) > 0 || Number(d.mal) > 0 || Number(d.susp) > 0) {
      const detections = t('summaryVtDetections', {
        mal: Number(d.mal) || 0,
        susp: Number(d.susp) || 0,
        und: Number(d.und) || 0,
        harm: Number(d.harm) || 0,
      });
      if (ctx.profile === 'triage') {
        // A ticket note gets one line per source; the counts already hold the ratio.
        const family = String(d.suggestedLabel || '');
        return [family ? `${detections} · ${t('summarySuggestedThreat', { label: family })}` : detections];
      }
      lines.push(detections);
      if (d.ratio) {
        lines.push(t('summaryDetectionRatio', { ratio: String(d.ratio) }));
      }
    }
    return lines;
  }

  if (sectionId === 'vt.reputation') {
    const rep = formatReputationSummary(d.reputation);
    if (rep !== '—') {
      lines.push(t('summaryVtReputation', { rep }));
    }
    return lines;
  }

  if (sectionId === 'vt.context') {
    const suggested = String(d.suggestedLabel || '');
    if (suggested && ctx.profile !== 'triage') {
      lines.push(t('summarySuggestedThreat', { label: suggested }));
    }
    const tags = Array.isArray(d.tags) ? (d.tags as string[]) : [];
    if (tags.length) {
      lines.push(t('summaryTags', { tags: tags.join(', ') }));
    }
    const names = Array.isArray(d.popularNames) ? (d.popularNames as string[]) : [];
    if (names.length) {
      lines.push(t('summaryPopularNames', { names: names.join(', ') }));
    }
    const labels = Array.isArray(d.distinctLabels) ? (d.distinctLabels as string[]) : [];
    if (labels.length) {
      lines.push(t('summaryDistinctLabels', { labels: labels.join(', ') }));
    }
    return lines;
  }

  if (sectionId === 'vt.details') {
    const detailMap = (d.details || {}) as Record<string, string>;
    const allow = DETAIL_ALLOWLIST[kind] || [];
    for (const id of allow) {
      const raw = detailMap[id];
      if (!raw) continue;
      const val = formatDetailRowValue({ id, value: raw }, t);
      if (val) {
        lines.push(`${t(id)}: ${val}`);
      }
    }
    return lines;
  }

  if (sectionId === 'vt.whois') {
    const whois = String(d.whois || '').trim();
    if (whois && kind === 'domain') {
      lines.push(t('summaryWhois', { whois }));
    }
    return lines;
  }

  if (sectionId === 'vt.engines') {
    const engines = Array.isArray(d.engines) ? (d.engines as string[]) : [];
    if (engines.length) {
      lines.push(t('summaryFlaggingEngines', { engines: engines.join(', ') }));
    }
    return lines;
  }

  if (sectionId === 'vt.mitre') {
    const ids = Array.isArray(d.mitreIds) ? (d.mitreIds as string[]) : [];
    if (ids.length && kind === 'file') {
      lines.push(t('summaryMitre', { ids: ids.join(', ') }));
    }
    return lines;
  }

  if (sectionId === 'vt.sandbox') {
    const sandbox = Array.isArray(d.sandbox) ? (d.sandbox as string[]) : [];
    if (sandbox.length && kind === 'file') {
      for (const row of sandbox) {
        lines.push(t('summarySandboxLine', { row }));
      }
    }
    return lines;
  }

  return lines;
}

export const vtSummaryContributor: SummaryContributor = {
  id: 'vt',
  order: 10,
  applies: (kind) => VT_KINDS.has(String(kind)),
  sections: SECTIONS,
  contribute: (payload) => contribute(payload),
  renderSection,
};
