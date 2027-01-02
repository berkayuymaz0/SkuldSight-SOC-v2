import { useEffect, useState, type ReactElement } from 'react';
import { Activity } from 'lucide-react';

import { sendMessage } from '@/messaging/protocol';
import { ABUSECH_SOURCES, ABUSECH_VAULT_ID } from '@/shared/integrations/abusech';
import { KEYLESS_SOURCES } from '@/shared/integrations/keyless';
import { loadIntegrationEnabledMap } from '../../integrations/enabled';
import { onOptionsTabChange } from '../../tabs';
import type { IntegrationPeerStats } from '../data/selectors';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { EmptyState } from '../components/EmptyState';
import type { TranslateFn } from '../lib/i18n';
import { cn } from '../lib/utils';

interface KeyPresence {
  id: string;
  /** Turned off in the settings; a key makes no difference then. */
  off: boolean;
  hasKey: boolean;
  expired: boolean;
}

interface VtQuota {
  label: string;
  used?: number;
  allowed?: number;
}

function keyStatusLabel(k: KeyPresence, t: TranslateFn): string {
  if (k.off) return t('optStatusOff');
  if (k.expired) return t('optDashHealthExpired');
  if (k.hasKey) return t('optDashHealthOk');
  return t('optDashHealthMissing');
}

function keyChipClass(k: KeyPresence): string {
  if (k.off) return 'dash-health-chip-off';
  if (k.expired) return 'dash-health-chip-error';
  if (k.hasKey) return 'dash-health-chip-ok';
  return 'dash-health-chip-warn';
}

function QuotaRow({ quota }: { quota: VtQuota }): ReactElement | null {
  if (quota.used == null || quota.allowed == null || quota.allowed <= 0) return null;
  const pct = Math.min(100, Math.max(0, (quota.used / quota.allowed) * 100));
  return (
    <li className="dash-quota-row">
      <div className="dash-quota-head">
        <span>{quota.label}</span>
        <span className="tw:tabular-nums tw:text-text">
          {quota.used} / {quota.allowed}
        </span>
      </div>
      <div
        className="dash-quota-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={quota.allowed}
        aria-valuenow={quota.used}
        aria-label={quota.label}
      >
        <div className="dash-quota-fill" style={{ width: `${pct}%` }} />
      </div>
    </li>
  );
}

export function IntegrationHealth({
  peerStats,
  reloads,
  t,
}: {
  peerStats: IntegrationPeerStats[];
  /** Counts presses of the refresh button. */
  reloads: number;
  t: TranslateFn;
}): ReactElement {
  const [keys, setKeys] = useState<KeyPresence[]>([]);
  const [quotas, setQuotas] = useState<VtQuota[]>([]);
  const [enabled, setEnabled] = useState<Record<string, boolean>>({});
  const [opened, setOpened] = useState(0);

  // Keys and sources change on the other tabs of this page.
  useEffect(() => onOptionsTabChange((tab) => {
    if (tab === 'analytics') setOpened((n) => n + 1);
  }), []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const map = await loadIntegrationEnabledMap();
      if (cancelled) return;
      setEnabled(map);
      const abusechOff = ABUSECH_SOURCES.every(({ id }) => map[id] === false);
      try {
        const [vt, abuse, urlscan, abusech, otx] = await Promise.all([
          sendMessage('HAS_API_KEY', { integrationId: 'vt' }),
          sendMessage('HAS_API_KEY', { integrationId: 'abuse' }),
          sendMessage('HAS_API_KEY', { integrationId: 'urlscan' }),
          sendMessage('HAS_API_KEY', { integrationId: ABUSECH_VAULT_ID }),
          sendMessage('HAS_API_KEY', { integrationId: 'otx' }),
        ]);
        if (cancelled) return;
        setKeys([
          { id: 'otx', off: map.otx === false, hasKey: !!otx?.hasKey, expired: !!otx?.expired },
          { id: 'abuse.ch', off: abusechOff, hasKey: !!abusech?.hasKey, expired: !!abusech?.expired },
          {
            id: 'vt',
            off: map.vt === false,
            hasKey: !!(vt as { hasKey?: boolean }).hasKey,
            expired: !!(vt as { expired?: boolean }).expired,
          },
          {
            id: 'abuse',
            off: map.abuse === false,
            hasKey: !!(abuse as { hasKey?: boolean }).hasKey,
            expired: !!(abuse as { expired?: boolean }).expired,
          },
          {
            id: 'urlscan',
            off: map.urlscan === false,
            hasKey: !!(urlscan as { hasKey?: boolean }).hasKey,
            expired: !!(urlscan as { expired?: boolean }).expired,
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
  }, [t, reloads, opened]);

  const keyless = [{ id: 'usom', name: 'usom' }, ...KEYLESS_SOURCES];
  const keylessNames = keyless.map(({ name }) => name);
  const keyChips: KeyPresence[] = [
    ...keys,
    ...keyless.map(({ id, name }) => ({ id: name, off: enabled[id] === false, hasKey: false, expired: false })),
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('optDashHealthTitle')}</CardTitle>
        <CardDescription>{t('optDashHealthSub')}</CardDescription>
      </CardHeader>
      <CardContent className="tw:flex tw:flex-col tw:gap-3">
        <div className="tw:flex tw:flex-wrap tw:gap-2">
          {keyChips.map((k) => (
            <span
              key={k.id}
              className={cn(
                'dash-health-chip',
                (k.off || !keylessNames.includes(k.id)) && keyChipClass(k),
              )}
            >
              <span className="dash-health-chip-id">{k.id.toUpperCase()}</span>
              <span className="dash-health-chip-status">
                {!k.off && keylessNames.includes(k.id) ? t('optDashHealthNoKey') : keyStatusLabel(k, t)}
              </span>
            </span>
          ))}
        </div>

        {quotas.length > 0 && (
          <div className="tw:text-xs tw:text-muted">
            <div className="tw:mb-1.5 tw:font-medium tw:text-text">{t('optDashHealthQuotas')}</div>
            <ul className="tw:space-y-2">
              {quotas.map((q) => (
                <QuotaRow key={q.label} quota={q} />
              ))}
            </ul>
          </div>
        )}

        {peerStats.length === 0 ? (
          <EmptyState icon={Activity} message={t('optDashCollecting')} compact />
        ) : (
          <ul className="tw:space-y-1.5">
            {peerStats.map((p) => {
              const tone =
                p.error > 0 && p.successRate < 50
                  ? 'error'
                  : p.rateLimitHits > 0 || (p.error > 0 && p.successRate < 90)
                    ? 'warn'
                    : 'ok';
              return (
                <li
                  key={p.id}
                  className={cn(
                    'dash-peer-row',
                    tone === 'ok' && 'dash-peer-row-ok',
                    tone === 'warn' && 'dash-peer-row-warn',
                    tone === 'error' && 'dash-peer-row-error',
                  )}
                >
                  <span className="dash-peer-id">{p.id}</span>
                  <span className="dash-peer-stats">
                    {t('optDashHealthSuccess', { n: p.successRate.toFixed(0) })}
                    {p.rateLimitHits > 0
                      ? ` · ${t('optDashHealthRateHits', { n: p.rateLimitHits })}`
                      : ''}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
