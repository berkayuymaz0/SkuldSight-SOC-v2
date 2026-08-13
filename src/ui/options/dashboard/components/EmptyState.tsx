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
      <Icon className="dash-empty-icon" aria-hidden="true" />
      <p className="dash-empty-text">{message}</p>
    </div>
  );
}
