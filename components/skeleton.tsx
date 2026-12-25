import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

export const Skeleton = ({ className }: { className?: string }) => (
  <span aria-hidden className={cn('bg-foreground/8 block h-3.5 animate-pulse rounded-md', className)} />
)

interface SkeletonLinesProps {
  className?: string
  children?: ReactNode
  lines?: string[]
}

export const SkeletonLines = ({ className, children, lines }: SkeletonLinesProps) => (
  <div className={className}>
    {children}
    {lines?.map((line, index) => (
      <Skeleton key={index} className={line} />
    ))}
  </div>
)

export const SkeletonStatus = ({ className, children, lines, label = 'Caricamento…' }: SkeletonLinesProps & { label?: string }) => (
  <SkeletonLines className={cn('relative', className)} lines={lines}>
    <output aria-label={label} className="sr-only" />
    {children}
  </SkeletonLines>
)

export const SkeletonList = ({ count, children }: { count: number; children: (index: number) => ReactNode }) =>
  Array.from({ length: count }, (_, index) => <div key={index}>{children(index)}</div>)

export const SkeletonRow = ({ className, avatar, lines }: { className?: string; avatar?: string; lines: string[] }) => (
  <div className={cn('flex gap-3', className)}>
    <Skeleton className={cn('size-9 shrink-0 rounded-full', avatar)} />
    <SkeletonLines className="min-w-0 flex-1 space-y-2.5" lines={lines} />
  </div>
)
