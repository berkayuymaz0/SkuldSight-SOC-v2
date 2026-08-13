import { useEffect, useState } from 'react';

import { lang, setLang } from '@/i18n';

export type UiLang = 'en' | 'tr';

/** UI language for dashboard widgets (heatmap day labels, etc.). */
export function useUiLang(): UiLang {
  const [uiLang, setUiLang] = useState<UiLang>(() => (lang() === 'tr' ? 'tr' : 'en'));

  useEffect(() => {
    const onChanged = (
      changes: { [key: string]: chrome.storage.StorageChange },
      area: string,
    ) => {
      if (area !== 'local') return;
      const langChange = changes.vtUiLang;
      if (!langChange) return;
      const next = String(langChange.newValue ?? 'en');
      setLang(next === 'tr' ? 'tr' : 'en');
      setUiLang(next === 'tr' ? 'tr' : 'en');
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, []);

  return uiLang;
}

/** ECharts calendar dayLabel nameMap — custom array for Turkish. */
export function heatmapDayNames(uiLang: UiLang): string[] | 'en' {
  if (uiLang === 'tr') return ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
  return 'en';
}
