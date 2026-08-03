import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '../../lib/utils';

// `dash-focusable` carries the shared `--focus-ring` box-shadow; that token is a
// full shadow value, not a colour, so it cannot go through Tailwind's `ring-*`.
const buttonVariants = cva(
  'dash-focusable tw:inline-flex tw:items-center tw:justify-center tw:gap-1.5 tw:rounded-md tw:text-sm tw:font-medium tw:transition-colors tw:disabled:pointer-events-none tw:disabled:opacity-50',
  {
    variants: {
      variant: {
        default:
          'tw:bg-[var(--accent)] tw:text-[var(--bg)] tw:hover:opacity-90',
        outline:
          'tw:border tw:border-border tw:bg-transparent tw:text-text tw:hover:bg-[var(--surface-soft)]',
        ghost: 'tw:text-muted tw:hover:bg-[var(--surface-soft)] tw:hover:text-text',
        secondary:
          'tw:bg-[var(--surface-2)] tw:text-text tw:hover:opacity-90',
      },
      size: {
        default: 'tw:h-9 tw:px-3 tw:py-2',
        sm: 'tw:h-8 tw:px-2.5 tw:text-xs',
        icon: 'tw:h-8 tw:w-8',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp className={cn(buttonVariants({ variant, size }), className)} ref={ref} {...props} />
    );
  },
);
Button.displayName = 'Button';
