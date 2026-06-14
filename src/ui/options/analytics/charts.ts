// Options analitik paneli — SVG ve DOM grafik çizimi.

import type { KindCounts } from '@/shared/analytics';

import { SVG_NS, dom, KIND_ORDER } from '../state';
import { t } from '../settings';
import { kindLabel, threatLevelLabel } from './view-model';

/** SVG namespace ile öğe oluşturur; isteğe bağlı ebeveyne ekler. */
function svg(
  name: string,
  attrs: Record<string, string | number | undefined> | null,
  parent?: SVGElement | HTMLElement,
): SVGElement {
  const el = document.createElementNS(SVG_NS, name);
  if (attrs) {
    Object.entries(attrs).forEach(([k, v]) => {
      if (v !== undefined && v !== null) {
        el.setAttribute(k, String(v));
      }
    });
  }
  parent?.appendChild(el);
  return el;
}
/** DOM düğümünün tüm alt öğelerini kaldırır. */
function clearNode(node: ParentNode | null): void {
  if (!node) return;
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}
/** CSS değişkeninden tema rengini okur; yoksa yedek rengi döner. */
function themeColor(name: string, fallback: string): string {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name);
    const trimmed = (v || '').trim();
    return trimmed || fallback;
  } catch {
    return fallback;
  }
}
/** Grafiklerde kullanılan tehdit ve nötr renk paletini tema değişkenlerinden toplar. */
function chartColors() {
  return {
    malicious: themeColor('--danger', '#f87171'),
    suspicious: themeColor('--warn', '#fbbf24'),
    clean: themeColor('--accent', '#34d399'),
    info: themeColor('--info', '#38bdf8'),
    muted: themeColor('--muted', '#91a2be'),
    border: 'rgba(148,163,184,0.18)',
    empty: 'rgba(148,163,184,0.18)',
  };
}
/** Grafik alanında veri yokken boş durum mesajı gösterir. */
function showEmpty(node: Element, message?: string): void {
  clearNode(node);
  const text = message || t('optChartNoData');
  if (node.tagName?.toLowerCase() === 'svg') {
    const vb = (node.getAttribute('viewBox') || '0 0 360 160').split(/\s+/).map(Number);
    const w = vb[2] || 360;
    const h = vb[3] || 160;
    const t1 = svg(
      'text',
      {
        x: w / 2,
        y: h / 2,
        'text-anchor': 'middle',
        'dominant-baseline': 'middle',
        'font-family': 'inherit',
        'font-size': '13',
        fill: themeColor('--muted', '#91a2be'),
      },
      node as SVGElement,
    );
    t1.textContent = text;
    return;
  }
  const div = document.createElement('div');
  div.className = 'chart-empty';
  div.innerHTML =
    '<svg class="chart-empty-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" ' +
    'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M3 3v18h18" /><path d="M7 14l3-3 3 2 4-5" />' +
    '</svg>' +
    '<span class="chart-empty-text"></span>';
  div.querySelector('.chart-empty-text')!.textContent = text;
  node.appendChild(div);
}
/** Grafik altındaki özet chip metnini günceller. */
function setChartChip(el: HTMLElement | null, text: string): void {
  if (!el) return;
  el.textContent = text && String(text).trim() ? String(text) : '—';
}
/** Tehdit dağılımını donut grafiği ve legend olarak çizer. */
export function renderDonut(
  target: SVGSVGElement | null,
  legendEl: HTMLUListElement | null,
  threats: { malicious: number; suspicious: number; clean: number },
): void {
  if (!target) return;
  clearNode(target);
  clearNode(legendEl);
  const total = threats.malicious + threats.suspicious + threats.clean;
  const colors = chartColors();
  target.classList.add('chart-fade');
  setChartChip(dom.chartDonutMeta, `${t('optChartThreatsTotal')}: ${total}`);

  const cx = 100;
  const cy = 100;
  const r = 78;
  const stroke = 14;
  const circumference = 2 * Math.PI * r;

  svg('circle', { cx, cy, r, fill: 'none', stroke: colors.empty, 'stroke-width': stroke }, target);

  if (total > 0) {
    const segments = [
      { key: 'malicious', value: threats.malicious, color: colors.malicious },
      { key: 'suspicious', value: threats.suspicious, color: colors.suspicious },
      { key: 'clean', value: threats.clean, color: colors.clean },
    ].filter((s) => s.value > 0);

    let offset = 0;
    segments.forEach((s) => {
      const len = (s.value / total) * circumference;
      const c = svg(
        'circle',
        {
          cx,
          cy,
          r,
          fill: 'none',
          stroke: s.color,
          'stroke-width': stroke,
          opacity: '0.88',
          'stroke-dasharray': `${len} ${circumference - len}`,
          'stroke-dashoffset': -offset,
          transform: `rotate(-90 ${cx} ${cy})`,
          'stroke-linecap': 'butt',
        },
        target,
      );
      const title = svg('title', {}, c);
      title.textContent = `${threatLevelLabel(s.key)}: ${s.value}`;
      offset += len;
    });
  }

  const totalText = svg(
    'text',
    {
      x: cx,
      y: cy - 3,
      'text-anchor': 'middle',
      'font-family': 'inherit',
      'font-size': '20',
      'font-weight': '600',
      fill: themeColor('--text', '#e5edf8'),
    },
    target,
  );
  totalText.textContent = String(total);

  const totalSub = svg(
    'text',
    {
      x: cx,
      y: cy + 14,
      'text-anchor': 'middle',
      'font-family': 'inherit',
      'font-size': '10',
      'letter-spacing': '0.06em',
      'text-transform': 'uppercase',
      fill: colors.muted,
    },
    target,
  );
  totalSub.textContent = t('optChartThreatsTotal');

  const legendData = [
    { key: 'malicious', label: t('optThreatMalicious'), value: threats.malicious, color: colors.malicious },
    { key: 'suspicious', label: t('optThreatSuspicious'), value: threats.suspicious, color: colors.suspicious },
    { key: 'clean', label: t('optThreatClean'), value: threats.clean, color: colors.clean },
  ];
  legendData.forEach((item) => {
    const li = document.createElement('li');
    li.className = 'legend-item';
    const dot = document.createElement('span');
    dot.className = 'legend-dot';
    dot.style.setProperty('--legend-color', item.color);
    const label = document.createElement('span');
    label.className = 'legend-label';
    label.textContent = item.label;
    const value = document.createElement('span');
    value.className = 'legend-value';
    value.textContent = String(item.value);
    li.appendChild(dot);
    li.appendChild(label);
    li.appendChild(value);
    legendEl?.appendChild(li);
  });
}
/** IoC türüne göre tarama sayılarını yatay çubuk grafiği olarak gösterir. */
export function renderBars(target: HTMLElement | null, byKind: KindCounts): void {
  if (!target) return;
  clearNode(target);
  target.classList.add('chart-fade');
  const items = KIND_ORDER.map((k) => ({
    key: k,
    label: kindLabel(k),
    value: byKind[k] || 0,
  })).filter((it) => it.value > 0);

  if (items.length === 0) {
    setChartChip(dom.chartBarsMeta, '');
    showEmpty(target, t('optChartNoData'));
    return;
  }

  const max = items.reduce((m, it) => Math.max(m, it.value), 0);
  const top = items.reduce<(typeof items)[number] | null>((best, it) => (!best || it.value > best.value ? it : best), null);
  setChartChip(dom.chartBarsMeta, `${top ? top.label : '—'}: ${top ? top.value : 0}`);

  items.forEach((it) => {
    const row = document.createElement('div');
    row.className = 'bar-row';
    const label = document.createElement('span');
    label.className = 'bar-label';
    label.textContent = it.label;
    const track = document.createElement('div');
    track.className = 'bar-track';
    track.title = `${it.label}: ${it.value}`;
    const fill = document.createElement('div');
    fill.className = 'bar-fill';
    const pct = max > 0 ? Math.max(2, (it.value / max) * 100) : 0;
    fill.style.width = `${pct}%`;
    track.appendChild(fill);
    const value = document.createElement('span');
    value.className = 'bar-value';
    value.textContent = String(it.value);
    row.appendChild(label);
    row.appendChild(track);
    row.appendChild(value);
    target.appendChild(row);
  });
}
/** Son iki haftalık günlük tarama aktivitesini zaman çizelgesi olarak çizer. */
export function renderTimeline(
  target: HTMLElement | null,
  days: Array<{ key: string; count: number; label: string }>,
): void {
  if (!target) return;
  clearNode(target);
  target.classList.add('chart-fade');
  const total = days.reduce((s, d) => s + d.count, 0);

  if (total === 0) {
    setChartChip(dom.chartTimelineMeta, '');
    showEmpty(target, t('optChartNoData'));
    return;
  }

  const max = days.reduce((m, d) => Math.max(m, d.count), 0) || 1;
  setChartChip(dom.chartTimelineMeta, t('optChartActivityPeak', { n: max }));

  const peak = document.createElement('div');
  peak.className = 'timeline-axis';
  peak.textContent = t('optChartActivityPeak', { n: max });
  target.appendChild(peak);

  const track = document.createElement('div');
  track.className = 'timeline-track';
  const bars = document.createElement('div');
  bars.className = 'timeline-bars';
  days.forEach((d) => {
    const bar = document.createElement('div');
    bar.className = `timeline-bar${d.count > 0 ? '' : ' is-empty'}`;
    const pct = d.count > 0 ? Math.max(3, (d.count / max) * 100) : 5;
    bar.style.height = `${pct}%`;
    bar.title = `${d.key}: ${d.count}`;
    bars.appendChild(bar);
  });
  track.appendChild(bars);
  target.appendChild(track);

  const labels = document.createElement('div');
  labels.className = 'timeline-labels';
  const sparseIdx = [0, Math.floor(days.length / 2), days.length - 1];
  sparseIdx.forEach((i) => {
    const span = document.createElement('span');
    span.textContent = days[i]?.label ?? '';
    labels.appendChild(span);
  });
  target.appendChild(labels);
}
/** En son batch taramasının sonuç dağılımını yığılmış çubuk ve legend ile gösterir. */
export function renderBatch(
  target: SVGSVGElement | null,
  legendEl: HTMLUListElement | null,
  metaEl: HTMLElement | null,
  latest: unknown,
): void {
  if (!target) return;
  clearNode(target);
  clearNode(legendEl);
  target.classList.add('chart-fade');
  const colors = chartColors();

  const batch = latest as {
    counts?: Record<string, number>;
    total?: number;
    fileName?: string;
  } | null;

  if (!batch?.counts) {
    if (metaEl) metaEl.textContent = t('optChartBatchEmpty');
    setChartChip(dom.chartBatchStat, '');
    showEmpty(target, t('optChartNoData'));
    return;
  }

  const c = batch.counts;
  const total = Math.max(1, Number(batch.total) || 0);
  setChartChip(dom.chartBatchStat, `${t('optChartThreatsTotal')}: ${total}`);
  const segments = [
    { key: 'malicious', label: t('optThreatMalicious'), value: c.malicious || 0, color: colors.malicious },
    { key: 'suspicious', label: t('optThreatSuspicious'), value: c.suspicious || 0, color: colors.suspicious },
    { key: 'clean', label: t('optThreatClean'), value: c.clean || 0, color: colors.clean },
    { key: 'error', label: t('batchError'), value: c.error || 0, color: colors.muted },
    { key: 'empty', label: t('batchEmpty'), value: c.empty || 0, color: colors.border },
  ];

  const barH = 11;
  const barY = 7;
  const width = 360;
  target.setAttribute('viewBox', `0 0 ${width} 26`);

  svg('rect', { x: 0, y: barY, width, height: barH, rx: 4, ry: 4, fill: colors.empty }, target);

  let offset = 0;
  segments.forEach((s) => {
    if (s.value <= 0) return;
    const w = (s.value / total) * width;
    const r = svg(
      'rect',
      { x: offset, y: barY, width: Math.max(2, w), height: barH, fill: s.color, opacity: '0.82' },
      target,
    );
    const tt = svg('title', {}, r);
    tt.textContent = `${s.label}: ${s.value}`;
    offset += w;
  });

  const fileName = batch.fileName ? String(batch.fileName) : t('batchSummaryUnknownFile');
  if (metaEl) {
    metaEl.textContent = t('optChartBatchMeta', {
      total,
      file: fileName.length > 64 ? `${fileName.slice(0, 61)}…` : fileName,
    });
  }

  segments.forEach((s) => {
    if (s.value <= 0) return;
    const li = document.createElement('li');
    li.className = 'legend-item';
    const dot = document.createElement('span');
    dot.className = 'legend-dot';
    dot.style.setProperty('--legend-color', s.color);
    const label = document.createElement('span');
    label.className = 'legend-label';
    label.textContent = s.label;
    const value = document.createElement('span');
    value.className = 'legend-value';
    value.textContent = String(s.value);
    li.appendChild(dot);
    li.appendChild(label);
    li.appendChild(value);
    legendEl?.appendChild(li);
  });
}
