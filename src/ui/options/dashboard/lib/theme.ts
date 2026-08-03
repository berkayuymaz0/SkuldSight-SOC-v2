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
}

function readCssVar(name: string, fallback: string): string {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  } catch {
    return fallback;
  }
}

export function readThemeColors(): DashboardThemeColors {
  const themeAttr = document.documentElement.getAttribute('data-theme');
  return {
    text: readCssVar('--text', '#e5edf8'),
    muted: readCssVar('--muted', '#91a2be'),
    border: readCssVar('--border', 'rgba(148,163,184,0.18)'),
    accent: readCssVar('--accent', '#34d399'),
    danger: readCssVar('--danger', '#f87171'),
    warn: readCssVar('--warn', '#fbbf24'),
    info: readCssVar('--info', '#38bdf8'),
    clean: readCssVar('--clean', readCssVar('--accent', '#34d399')),
    surface: readCssVar('--surface', '#1a2332'),
    theme: themeAttr === 'light' ? 'light' : 'dark',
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
