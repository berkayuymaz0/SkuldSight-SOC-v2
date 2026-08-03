import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '../../lib/utils';

const badgeVariants = cva(
  'tw:inline-flex tw:items-center tw:rounded-full tw:px-2 tw:py-0.5 tw:text-xs tw:font-medium',
  {
    variants: {
      variant: {
        default: 'tw:bg-[var(--surface-soft)] tw:text-text',
        malicious: 'tw:bg-[var(--malicious-bg)] tw:text-[var(--malicious)]',
        suspicious: 'tw:bg-[var(--suspicious-bg)] tw:text-[var(--suspicious)]',
        clean: 'tw:bg-[var(--clean-bg)] tw:text-[var(--clean)]',
        error: 'tw:bg-[var(--danger)]/15 tw:text-danger',
        muted: 'tw:bg-[var(--surface-2)] tw:text-muted',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps): React.ReactElement {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
