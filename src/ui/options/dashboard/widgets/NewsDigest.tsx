import type { ReactElement } from 'react';

import { normalizeExternalHttpUrl } from '@/shared/safe-external-url';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import type { TranslateFn } from '../lib/i18n';

export function NewsDigest({
  items,
  t,
}: {
  items: Array<{ title: string; link: string; pubDate: string; source: string }>;
  t: TranslateFn;
}): ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('optDashNewsTitle')}</CardTitle>
        <CardDescription>{t('optDashNewsSub')}</CardDescription>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <div className="dash-empty">{t('optDashNewsEmpty')}</div>
        ) : (
          <ul className="tw:space-y-2">
            {items.map((item) => {
              const href = normalizeExternalHttpUrl(item.link);
              const safe = href !== '#';
              return (
                <li
                  key={item.link}
                  className="tw:border-b tw:border-border/50 tw:pb-2 tw:last:border-0 tw:last:pb-0"
                >
                  {safe ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="tw:text-sm tw:font-medium tw:text-accent tw:hover:underline"
                    >
                      {item.title}
                    </a>
                  ) : (
                    <span className="tw:text-sm tw:font-medium">{item.title}</span>
                  )}
                  <div className="tw:mt-0.5 tw:text-xs tw:text-muted">
                    {item.source}
                    {item.pubDate ? ` · ${item.pubDate}` : ''}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
