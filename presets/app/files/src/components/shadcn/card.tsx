import { cn } from '#src/themes/cn';
import type { ComponentProps } from 'react';

export const Card = ({ className, ...props }: ComponentProps<'div'>) => {
  return (
    <div
      className={cn('rounded-lg border bg-card text-card-foreground shadow-sm', className)}
      {...props}
    />
  );
};
