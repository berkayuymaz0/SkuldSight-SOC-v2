import { useEffect, useState, type ReactElement } from 'react';

import { sendMessage } from '@/messaging/protocol';
import type { IntegrationPeerStats } from '../data/selectors';
import { Badge } from '../components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import type { TranslateFn } from '../lib/i18n';

interface KeyPresence {
  id: string;
  hasKey: boolean;
  expired: boolean;
}

interface VtQuota {
  label: string;
  used?: number;
  allowed?: number;
}

export function IntegrationHealth({
  peerStats,
  t,
}: {
  peerStats: IntegrationPeerStats[];
  t: TranslateFn;
}): ReactElement {
  const [keys, setKeys] = useState<KeyPresence[]>([]);
  const [quotas, setQuotas] = useState<VtQuota[]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [vt, abuse] = await Promise.all([
          sendMessage('HAS_API_KEY', { integrationId: 'vt' }),
          sendMessage('HAS_API_KEY', { integrationId: 'abuse' }),
        ]);
        if (cancelled) return;
        setKeys([
          {
            id: 'vt',
            hasKey: !!(vt as { hasKey?: boolean }).hasKey,
            expired: !!(vt as { expired?: boolean }).expired,
          },
          {
            id: 'abuse',
            hasKey: !!(abuse as { hasKey?: boolean }).hasKey,
            expired: !!(abuse as { expired?: boolean }).expired,
          },
        ]);
      } catch (err) {
        console.error('[SkuldSight:dashboard:health:keys]', err);
      }
      try {
        const q = await sendMessage('GET_VT_QUOTAS', undefined);
        if (cancelled) return;
        const next: VtQuota[] = [];
        const daily = (q as { daily?: { used?: number; allowed?: number } }).daily;
        const monthly = (q as { monthly?: { used?: number; allowed?: number } }).monthly;
        if (daily) {
          next.push({
            label: t('optDashQuotaDaily'),
            used: daily.used,
            allowed: daily.allowed,
          });
        }
        if (monthly) {
          next.push({
            label: t('optDashQuotaMonthly'),
            used: monthly.used,
            allowed: monthly.allowed,
          });
        }
        setQuotas(next);
      } catch (err) {
        console.error('[SkuldSight:dashboard:health:quotas]', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [t]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('optDashHealthTitle')}</CardTitle>
        <CardDescription>{t('optDashHealthSub')}</CardDescription>
      </CardHeader>
      <CardContent className="tw:flex tw:flex-col tw:gap-3">
        <div className="tw:flex tw:flex-wrap tw:gap-2">
          {keys.map((k) => (
            <Badge
              key={k.id}
              variant={k.expired ? 'error' : k.hasKey ? 'clean' : 'muted'}
            >
              {k.id.toUpperCase()}:{' '}
              {k.expired
                ? t('optDashHealthExpired')
                : k.hasKey
                  ? t('optDashHealthOk')
                  : t('optDashHealthMissing')}
            </Badge>
          ))}
          <Badge variant="muted">USOM: {t('optDashHealthNoKey')}</Badge>
        </div>

        {quotas.length > 0 && (
          <div className="tw:text-xs tw:text-muted">
            <div className="tw:mb-1 tw:font-medium tw:text-text">{t('optDashHealthQuotas')}</div>
            <ul className="tw:space-y-1">
              {quotas.map((q) => (
                <li key={q.label} className="tw:flex tw:justify-between tw:gap-2">
                  <span>{q.label}</span>
                  {q.used != null && q.allowed != null ? (
                    <span className="tw:tabular-nums tw:text-text">
                      {q.used} / {q.allowed}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        )}

        {peerStats.length === 0 ? (
          <div className="dash-empty tw:min-h-16">{t('optDashCollecting')}</div>
        ) : (
          <ul className="tw:space-y-2">
            {peerStats.map((p) => (
              <li
                key={p.id}
                className="tw:flex tw:items-center tw:justify-between tw:gap-2 tw:rounded-md tw:border tw:border-border tw:px-2 tw:py-1.5 tw:text-sm"
              >
                <span className="tw:font-medium tw:uppercase">{p.id}</span>
                <span className="tw:text-muted">
                  {t('optDashHealthSuccess', { n: p.successRate.toFixed(0) })}
                  {p.rateLimitHits > 0
                    ? ` · ${t('optDashHealthRateHits', { n: p.rateLimitHits })}`
                    : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
