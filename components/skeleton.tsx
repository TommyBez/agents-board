import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

export const Skeleton = ({ className }: { className?: string }) => (
  <span aria-hidden className={cn('bg-foreground/8 block h-3.5 animate-pulse rounded-md', className)} />
)

export const SkeletonStatus = ({
  className,
  children,
  label = 'Caricamento…',
}: {
  className?: string
  children: ReactNode
  label?: string
}) => (
  <div className={cn('relative', className)}>
    <output aria-label={label} className="sr-only" />
    {children}
  </div>
)

export const SkeletonList = ({ count, children }: { count: number; children: (index: number) => ReactNode }) =>
  Array.from({ length: count }, (_, index) => <div key={index}>{children(index)}</div>)

export const SkeletonRow = ({ className, avatar, lines }: { className?: string; avatar?: string; lines: string[] }) => (
  <div className={cn('flex gap-3', className)}>
    <Skeleton className={cn('size-9 shrink-0 rounded-full', avatar)} />
    <div className="min-w-0 flex-1 space-y-2.5">
      {lines.map((line, index) => (
        <Skeleton key={index} className={line} />
      ))}
    </div>
  </div>
)
