// Kopyalama ve paylaşım için IoC tarama sonuçlarından çok satırlı özet metni üretir.

import {
  formatDetailRowValue,
  formatReputationSummary,
  localizedIocKind,
  normSummaryToken,
  pushSummaryLine,
  SUMMARY_DETAIL_FIELD_KEY,
  SUMMARY_DETAIL_ORDER,
  type SummaryDetailRow,
  type SummaryPayload,
  type TranslateFn,
} from './fields';

export function buildSummaryLine(
  payload: unknown,
  translate?: TranslateFn,
  enabledFields?: Record<string, boolean> | null,
): string {
  const t: TranslateFn =
    typeof translate === 'function' ? translate : (key) => key;
  function fieldOn(key: string): boolean {
    return !enabledFields || enabledFields[key] === true;
  }
  const p =
    payload && typeof payload === 'object' ? (payload as SummaryPayload) : {};
  const s = p.stats ?? {};
  const kind = p.iocKind ?? '';
  const iocNorm = normSummaryToken(p.ioc);
  const seen = new Set<string>();
  if (iocNorm) {
    seen.add(iocNorm);
  }
  const lines: string[] = [];

  if (fieldOn('ioc')) {
    lines.push(
      t('summaryIoc', {
        ioc: p.ioc ?? '',
      }),
    );
  }
  const kindLabel = localizedIocKind(kind, t);
  if (kindLabel && fieldOn('kind')) {
    lines.push(
      t('summaryType', {
        kind: kindLabel,
      }),
    );
  }
  if (fieldOn('vt')) {
    lines.push(
      t('summaryVtDetections', {
        mal: s.malicious ?? 0,
        susp: s.suspicious ?? 0,
        und: s.undetected ?? 0,
      }),
    );
  }

  const rep = formatReputationSummary(p.reputation);
  if (rep !== '—' && fieldOn('reputation')) {
    pushSummaryLine(lines, seen, t('summaryReputation', { rep }), rep);
  }

  const tc = p.threatContext;
  const suggested =
    (tc?.suggestedLabel && String(tc.suggestedLabel).trim()) || '';
  if (suggested && fieldOn('suggestedThreat')) {
    pushSummaryLine(
      lines,
      seen,
      t('summarySuggestedThreat', { label: suggested }),
      suggested,
    );
  }

  const detailMap: Record<string, SummaryDetailRow> = {};
  if (Array.isArray(p.details)) {
    p.details.forEach((row) => {
      if (row?.id) {
        detailMap[row.id] = row;
      }
    });
  }
  const detailOrder = SUMMARY_DETAIL_ORDER[kind] ?? [];
  detailOrder.forEach((id) => {
    const fieldKey = SUMMARY_DETAIL_FIELD_KEY[id];
    if (fieldKey && !fieldOn(fieldKey)) {
      return;
    }
    const row = detailMap[id];
    if (!row) {
      return;
    }
    const val = formatDetailRowValue(row, t);
    if (!val) {
      return;
    }
    if (iocNorm && normSummaryToken(val) === iocNorm) {
      return;
    }
    pushSummaryLine(lines, seen, t(id) + ': ' + val, val);
  });

  const hero = p.hero;
  if (hero?.tagChips?.length && fieldOn('tags')) {
    const tags = hero.tagChips
      .map((c) => (c?.value ? String(c.value).trim() : ''))
      .filter(Boolean)
      .slice(0, 12)
      .join(', ');
    pushSummaryLine(lines, seen, t('summaryTags', { tags }), tags);
  }

  if (tc?.popularNames?.length) {
    const names = tc.popularNames
      .map((x) => (x?.value ? String(x.value).trim() : ''))
      .filter(Boolean)
      .slice(0, 6)
      .join(', ');
    if (names && normSummaryToken(names) !== normSummaryToken(suggested)) {
      pushSummaryLine(
        lines,
        seen,
        t('summaryPopularNames', { names }),
        names,
      );
    }
  }

  if (tc?.distinctLabels?.length && fieldOn('distinctLabels')) {
    const labels = tc.distinctLabels
      .map((x) => {
        if (!x) {
          return '';
        }
        const lbl = x.label != null ? String(x.label).trim() : '';
        if (!lbl) {
          return '';
        }
        const cnt = Number(x.count) || 0;
        return cnt > 1 ? lbl + ' (' + cnt + ')' : lbl;
      })
      .filter(Boolean)
      .slice(0, 8)
      .join(', ');
    const sugNorm = normSummaryToken(suggested);
    const labelsNorm = normSummaryToken(labels);
    if (
      labels &&
      labelsNorm !== sugNorm &&
      (!sugNorm || labelsNorm.indexOf(sugNorm) === -1)
    ) {
      pushSummaryLine(
        lines,
        seen,
        t('summaryDistinctLabels', { labels }),
        labels,
      );
    }
  }

  const mit = p.mitreTechniques;
  if (mit?.ids && mit.ids.length > 0 && fieldOn('mitre')) {
    const ids = mit.ids.slice(0, 12).join(', ');
    pushSummaryLine(lines, seen, t('summaryMitre', { ids }), ids);
  }

  if (fieldOn('time')) {
    lines.push(
      t('summaryTime', {
        time: new Date().toISOString(),
      }),
    );
  }
  if (fieldOn('reportLink')) {
    lines.push(
      t('summaryReport', {
        link: p.permalink ? String(p.permalink).trim() : '—',
      }),
    );
  }

  return lines.join('\n');
}
