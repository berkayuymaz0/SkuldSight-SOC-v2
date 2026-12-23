import type { ReactElement } from 'react';
import { Newspaper } from 'lucide-react';

import { uiLocale } from '@/i18n';
import { normalizeExternalHttpUrl } from '@/shared/safe-external-url';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { EmptyState } from '../components/EmptyState';
import type { TranslateFn } from '../lib/i18n';

/** Feeds deliver ISO or RFC 822 dates; text that does not parse is shown as is. */
function formatPubDate(raw: string): string {
  const date = new Date(raw);
  return Number.isNaN(date.getTime())
    ? raw
    : date.toLocaleString(uiLocale(), { dateStyle: 'medium', timeStyle: 'short' });
}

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
          <EmptyState icon={Newspaper} message={t('optDashNewsEmpty')} />
        ) : (
          <ul>
            {items.map((item) => {
              const href = normalizeExternalHttpUrl(item.link);
              const safe = href !== '#';
              return (
                <li key={item.link} className="dash-news-item">
                  {safe ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="dash-news-link tw:text-sm tw:font-medium"
                    >
                      {item.title}
                    </a>
                  ) : (
                    <span className="tw:text-sm tw:font-medium">{item.title}</span>
                  )}
                  <div className="tw:mt-0.5 tw:text-xs tw:text-muted">
                    {item.source}
                    {item.pubDate ? ` · ${formatPubDate(item.pubDate)}` : ''}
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
