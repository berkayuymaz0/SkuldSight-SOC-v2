import type { ReactElement } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

import { cn } from '../lib/utils';

export function SortIndicator({
  dir,
}: {
  dir: false | 'asc' | 'desc';
}): ReactElement | null {
  if (!dir) return null;
  const Icon = dir === 'asc' ? ChevronUp : ChevronDown;
  return (
    <Icon
      className={cn('dash-sort-icon', 'tw:inline-block tw:ml-0.5 tw:h-3 tw:w-3 tw:opacity-70')}
      aria-hidden="true"
    />
  );
}
