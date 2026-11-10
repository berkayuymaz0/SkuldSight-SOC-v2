import type { CSSProperties, ReactElement } from 'react';
import { ListOrdered } from 'lucide-react';

import type { TopListItem } from '../data/selectors';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { EmptyState } from '../components/EmptyState';
import type { TranslateFn } from '../lib/i18n';

const VERDICT_COLORS: Record<string, string> = {
  malicious: 'var(--malicious)',
  suspicious: 'var(--suspicious)',
  clean: 'var(--clean)',
  error: 'var(--danger)',
};

const VERDICT_KEYS = {
  malicious: 'optDashVerdictMalicious',
  suspicious: 'optDashVerdictSuspicious',
  clean: 'optDashVerdictClean',
  error: 'optDashVerdictError',
  unknown: 'optDashVerdictUnknown',
} as const;

function ListBlock({
  title,
  items,
  empty,
  t,
}: {
  title: string;
  items: TopListItem[];
  empty: string;
  t: TranslateFn;
}): ReactElement {
  return (
    <div className="tw:min-w-0">
      <h3 className="dash-list-label tw:mb-2">{title}</h3>
      {items.length === 0 ? (
        <EmptyState icon={ListOrdered} message={empty} compact />
      ) : (
        <ul className="tw:space-y-0.5">
          {items.map((item, index) => {
            const verdictLabel = item.verdict ? t(VERDICT_KEYS[item.verdict]) : '';
            return (
              <li
                key={`${item.kind}-${item.ioc}`}
                className="dash-top-row"
              >
                <span className="dash-top-rank" aria-hidden="true">
                  {index + 1}
                </span>
                <span
                  className="dash-dot"
                  style={
                    { '--dash-dot': VERDICT_COLORS[item.verdict ?? ''] } as CSSProperties
                  }
                  title={verdictLabel}
                  aria-label={verdictLabel}
                />
                {/* Full value stays reachable on hover; the row itself must not
                    grow the column or the sibling lists collapse. */}
                <span
                  className="tw:min-w-0 tw:flex-1 tw:truncate tw:font-mono tw:text-xs"
                  title={item.ioc}
                >
                  {item.ioc}
                </span>
                <span className="dash-top-count">×{item.count}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function TopLists({
  topDomains,
  topRiskyIps,
  topRepeats,
  hasEvents,
  t,
}: {
  topDomains: TopListItem[];
  topRiskyIps: TopListItem[];
  topRepeats: TopListItem[];
  hasEvents: boolean;
  t: TranslateFn;
}): ReactElement {
  const empty = hasEvents ? t('optDashNoMatches') : t('optDashCollecting');
  return (
    <Card className="tw:flex-1">
      <CardHeader>
        <CardTitle>{t('optDashTopTitle')}</CardTitle>
        <CardDescription>{t('optDashTopSub')}</CardDescription>
      </CardHeader>
      <CardContent className="tw:grid tw:gap-x-5 tw:gap-y-4 tw:sm:grid-cols-3">
        <ListBlock title={t('optDashTopDomains')} items={topDomains} empty={empty} t={t} />
        <ListBlock title={t('optDashTopRiskyIps')} items={topRiskyIps} empty={empty} t={t} />
        <ListBlock title={t('optDashTopRepeats')} items={topRepeats} empty={empty} t={t} />
      </CardContent>
    </Card>
  );
}
