// Theme gözlemcisi — html[data-theme] değişince ECharts renklerini yeniler.

import { useEffect, useState } from 'react';

export interface DashboardThemeColors {
  text: string;
  muted: string;
  border: string;
  accent: string;
  danger: string;
  warn: string;
  info: string;
  clean: string;
  surface: string;
  theme: 'light' | 'dark';
  kindIp: string;
  kindDomain: string;
  kindUrl: string;
  kindFile: string;
}

export type KindChartKey = 'ip' | 'domain' | 'url' | 'file';

/** IoC-kind palette for charts — prefers #dashboard-root CSS tokens. */
export function kindChartColor(
  colors: DashboardThemeColors,
  kind: KindChartKey,
): string {
  if (kind === 'ip') return colors.kindIp;
  if (kind === 'domain') return colors.kindDomain;
  if (kind === 'url') return colors.kindUrl;
  return colors.kindFile;
}

function readCssVar(name: string, fallback: string, el?: Element | null): string {
  try {
    const target = el ?? document.documentElement;
    const v = getComputedStyle(target).getPropertyValue(name).trim();
    return v || fallback;
  } catch {
    return fallback;
  }
}

export function readThemeColors(): DashboardThemeColors {
  const themeAttr = document.documentElement.getAttribute('data-theme');
  const dashRoot = document.getElementById('dashboard-root');
  const info = readCssVar('--info', '#38bdf8');
  const warn = readCssVar('--warn', '#fbbf24');
  const clean = readCssVar('--clean', readCssVar('--accent', '#34d399'));
  const theme: 'light' | 'dark' = themeAttr === 'light' ? 'light' : 'dark';
  return {
    text: readCssVar('--text', '#e5edf8'),
    muted: readCssVar('--muted', '#91a2be'),
    border: readCssVar('--border', 'rgba(148,163,184,0.18)'),
    accent: readCssVar('--accent', '#34d399'),
    danger: readCssVar('--danger', '#f87171'),
    warn,
    info,
    clean,
    surface: readCssVar('--surface', '#1a2332'),
    theme,
    kindIp: readCssVar('--dash-kind-ip', info, dashRoot),
    kindDomain: readCssVar(
      '--dash-kind-domain',
      theme === 'light' ? '#7c6af0' : '#a78bfa',
      dashRoot,
    ),
    kindUrl: readCssVar('--dash-kind-url', clean, dashRoot),
    kindFile: readCssVar('--dash-kind-file', warn, dashRoot),
  };
}

export function useThemeColors(): DashboardThemeColors {
  const [colors, setColors] = useState(readThemeColors);

  useEffect(() => {
    const obs = new MutationObserver(() => {
      setColors(readThemeColors());
    });
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => obs.disconnect();
  }, []);

  return colors;
}
