import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn('block h-3.5 animate-pulse rounded-md bg-foreground/8', className)} />
}

export function SkeletonStatus({ className, children, label = 'Caricamento…' }: { className?: string; children: ReactNode; label?: string }) {
  return (
    <div role="status" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  )
}

export function SkeletonList({ count, children }: { count: number; children: (index: number) => ReactNode }) {
  return Array.from({ length: count }, (_, index) => <div key={index}>{children(index)}</div>)
}

export function SkeletonRow({ className, avatar, children }: { className?: string; avatar?: string; children: ReactNode }) {
  return (
    <div className={cn('flex gap-3', className)}>
      <Skeleton className={cn('size-9 shrink-0 rounded-full', avatar)} />
      <div className="min-w-0 flex-1 space-y-2.5">{children}</div>
    </div>
  )
}
