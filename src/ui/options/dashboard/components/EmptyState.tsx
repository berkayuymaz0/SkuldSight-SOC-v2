import type { ReactElement } from 'react';
import type { LucideIcon } from 'lucide-react';

import { cn } from '../lib/utils';

export function EmptyState({
  icon: Icon,
  message,
  className,
  compact = false,
}: {
  icon: LucideIcon;
  message: string;
  className?: string;
  compact?: boolean;
}): ReactElement {
  return (
    <div
      className={cn('dash-empty-state', compact && 'dash-empty-state-compact', className)}
      role="status"
    >
      <span className="dash-empty-icon-wrap" aria-hidden="true">
        <Icon className="dash-empty-icon" />
      </span>
      <p className="dash-empty-text">{message}</p>
    </div>
  );
}
