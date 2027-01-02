import type { ReactElement } from 'react';
import { useMemo } from 'react';

import { useThemeColors } from '../lib/theme';

/** Stroke tone mapped through theme CSS vars (canvas-free SVG). */
export type SparklineTone = 'accent' | 'danger' | 'warn' | 'muted' | 'info';

const W = 120;
const H = 32;
const PAD = 2;

function buildPolyline(values: number[]): string {
  const max = Math.max(...values, 1);
  const n = values.length;
  if (n === 0) return '';
  const usableW = W - PAD * 2;
  const usableH = H - PAD * 2;
  return values
    .map((v, i) => {
      const x = PAD + (n === 1 ? usableW / 2 : (i / (n - 1)) * usableW);
      const y = PAD + usableH - (v / max) * usableH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export function Sparkline({
  values,
  tone = 'accent',
}: {
  values: number[];
  tone?: SparklineTone;
}): ReactElement {
  const colors = useThemeColors();
  const stroke =
    tone === 'danger'
      ? colors.danger
      : tone === 'warn'
        ? colors.warn
        : tone === 'muted'
          ? colors.muted
          : tone === 'info'
            ? colors.info
            : colors.accent;
  const hasData = values.some((v) => v > 0);
  const points = useMemo(() => (hasData ? buildPolyline(values) : ''), [hasData, values]);

  return (
    <svg
      className="tw:h-8 tw:w-full"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      role="img"
      aria-hidden="true"
    >
      {hasData && points ? (
        <>
          <polyline
            points={points}
            fill="none"
            stroke={stroke}
            strokeWidth={1.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          <polyline
            points={`${PAD},${H - PAD} ${points} ${W - PAD},${H - PAD}`}
            fill={stroke}
            fillOpacity={0.18}
            stroke="none"
          />
        </>
      ) : null}
    </svg>
  );
}
