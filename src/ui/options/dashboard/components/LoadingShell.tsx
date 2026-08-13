import type { ReactElement, ReactNode } from 'react';

import { cn } from '../lib/utils';

/** Shimmer overlay — keeps children (incl. ECharts hosts) mounted underneath. */
export function LoadingShell({
  loading,
  children,
  className,
}: {
  loading: boolean;
  children: ReactNode;
  className?: string;
}): ReactElement {
  return (
    <div className={cn('dash-loading-shell', className)}>
      {children}
      {loading ? (
        <div className="dash-loading-overlay" aria-hidden="true">
          <div className="dash-skeleton dash-skeleton-lg" />
          <div className="dash-skeleton dash-skeleton-md" />
          <div className="dash-skeleton dash-skeleton-sm" />
        </div>
      ) : null}
    </div>
  );
}
