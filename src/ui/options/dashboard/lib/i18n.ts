// React i18n köprüsü — @/i18n t() + vtUiLang storage aboneliği.

import { useCallback, useEffect, useState } from 'react';

import { lang, setLang, t as translate } from '@/i18n';

export type TranslateFn = (key: string, vars?: Record<string, string | number>) => string;

export function useT(): TranslateFn {
  const [version, setVersion] = useState(0);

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
      setVersion((v) => v + 1);
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, []);

  return useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      void version;
      void lang();
      return translate(key, vars);
    },
    [version],
  );
}
