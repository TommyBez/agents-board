import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

export const heading = 'text-[27px] leading-tight font-semibold tracking-[-.035em] text-balance sm:text-[32px]'
export const subheading = 'text-[18px] leading-tight font-semibold tracking-[-.022em]'
export const body = 'text-sm leading-relaxed text-muted-foreground'
export const link = 'inline-flex min-h-8 items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline'

export const Panel = ({
  children,
  className,
  'aria-label': ariaLabel,
}: {
  children: ReactNode
  className?: string
  'aria-label'?: string
}) => (
  <section aria-label={ariaLabel} className={cn('min-w-0 rounded-2xl border bg-white shadow-[0_1px_3px_#101e4410]', className)}>
    {children}
  </section>
)
