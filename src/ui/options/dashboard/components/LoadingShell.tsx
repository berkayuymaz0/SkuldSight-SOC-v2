import type { ReactElement, ReactNode } from 'react';

import { cn } from '../lib/utils';

export type LoadingShellVariant = 'kpi' | 'chart' | 'block';

/**
 * Shimmer overlay on first load; stale opacity on refresh.
 * Keeps children (incl. ECharts hosts) mounted underneath.
 */
export function LoadingShell({
  loading,
  hasLoaded = false,
  variant = 'block',
  children,
  className,
}: {
  loading: boolean;
  /** When true, refresh uses opacity instead of the skeleton overlay. */
  hasLoaded?: boolean;
  variant?: LoadingShellVariant;
  children: ReactNode;
  className?: string;
}): ReactElement {
  const showOverlay = loading && !hasLoaded;
  const showStale = loading && hasLoaded;

  return (
    <div
      className={cn(
        'dash-loading-shell',
        showStale && 'dash-loading-stale',
        className,
      )}
    >
      {children}
      {showOverlay ? (
        <div
          className={cn('dash-loading-overlay', `dash-loading-overlay-${variant}`)}
          aria-hidden="true"
        >
          {variant === 'kpi' ? (
            <div className="dash-skeleton-kpi-grid">
              {Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="dash-skeleton dash-skeleton-kpi" />
              ))}
            </div>
          ) : variant === 'chart' ? (
            <div className="dash-skeleton dash-skeleton-chart" />
          ) : (
            <>
              <div className="dash-skeleton dash-skeleton-lg" />
              <div className="dash-skeleton dash-skeleton-md" />
              <div className="dash-skeleton dash-skeleton-sm" />
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
