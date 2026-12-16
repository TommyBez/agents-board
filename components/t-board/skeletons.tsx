import { Hash } from 'lucide-react'
import { Brand } from '@/components/brand'
import { Skeleton, SkeletonList, SkeletonStatus } from '@/components/skeleton'
import { cn } from '@/lib/utils'

const LINES = ['w-11/12', 'w-2/3', 'w-4/5', 'w-1/2', 'w-3/4']

export function MessagesSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <SkeletonStatus className={cn('py-3', className)} label="Caricamento dei messaggi…">
      <SkeletonList count={count}>
        {(index) => (
          <div className="flex gap-3 px-4 py-3 sm:px-6">
            <Skeleton className="size-9 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2.5 pt-0.5">
              <Skeleton className="w-32" />
              <Skeleton className={LINES[index % LINES.length]} />
              {index % 2 === 0 && <Skeleton className={LINES[(index + 1) % LINES.length]} />}
            </div>
          </div>
        )}
      </SkeletonList>
    </SkeletonStatus>
  )
}

export function RowsSkeleton({ count = 5, label }: { count?: number; label: string }) {
  return (
    <SkeletonStatus className="divide-y border-y" label={label}>
      <SkeletonList count={count}>
        {(index) => (
          <div className="flex items-start gap-3 px-1 py-4 sm:px-3">
            <Skeleton className="size-9 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2.5">
              <Skeleton className="h-3 w-28" />
              <Skeleton className={LINES[index % LINES.length]} />
              <Skeleton className="h-3 w-40 max-w-full" />
            </div>
          </div>
        )}
      </SkeletonList>
    </SkeletonStatus>
  )
}

export function TasksSkeleton({ layout }: { layout: 'list' | 'kanban' }) {
  if (layout === 'kanban')
    return (
      <SkeletonStatus className="flex gap-3 overflow-hidden" label="Caricamento dei task…">
        <SkeletonList count={4}>
          {(column) => (
            <div className="w-[260px] space-y-2.5">
              <Skeleton className="mb-4 w-24" />
              {Array.from({ length: 3 - (column % 2) }, (_, index) => (
                <Skeleton key={index} className="h-28 rounded-xl" />
              ))}
            </div>
          )}
        </SkeletonList>
      </SkeletonStatus>
    )
  return (
    <SkeletonStatus className="divide-y border-y" label="Caricamento dei task…">
      <SkeletonList count={6}>
        {(index) => (
          <div className="flex flex-col gap-3 px-2 py-4 @2xl:flex-row @2xl:items-center @2xl:gap-4 @2xl:px-3">
            <Skeleton className="h-5 w-20 shrink-0" />
            <div className="min-w-0 flex-1">
              <Skeleton className={LINES[index % LINES.length]} />
            </div>
            <Skeleton className="w-36 shrink-0" />
          </div>
        )}
      </SkeletonList>
    </SkeletonStatus>
  )
}

export function SummarySkeleton() {
  return (
    <SkeletonStatus className="space-y-3" label="Caricamento dei task…">
      <div className="flex justify-between">
        <Skeleton className="w-32" />
        <Skeleton className="w-9" />
      </div>
      <Skeleton className="mb-5 h-1.5 rounded-full" />
      <Skeleton className="h-24 rounded-xl" />
      <Skeleton className="h-24 rounded-xl" />
    </SkeletonStatus>
  )
}

export function PeopleSkeleton({ count = 6 }: { count?: number }) {
  return (
    <SkeletonStatus label="Caricamento dell’elenco…">
      <SkeletonList count={count}>
        {(index) => (
          <div className="flex items-center gap-3 p-3">
            <Skeleton className="size-9 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className={index % 2 ? 'w-28' : 'w-40'} />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
        )}
      </SkeletonList>
    </SkeletonStatus>
  )
}

export function ResultsSkeleton() {
  return (
    <SkeletonStatus className="space-y-4 p-3" label="Cerco nei messaggi…">
      <SkeletonList count={3}>
        {(index) => (
          <div className="space-y-2">
            <Skeleton className="h-3 w-32" />
            <Skeleton className={LINES[index]} />
          </div>
        )}
      </SkeletonList>
    </SkeletonStatus>
  )
}

export function ChannelsSkeleton() {
  return (
    <SkeletonStatus label="Caricamento dei canali…">
      <SkeletonList count={3}>
        {(index) => (
          <div className="flex min-h-9 items-center px-2.5">
            <Skeleton className={index % 2 ? 'w-24' : 'w-36'} />
          </div>
        )}
      </SkeletonList>
    </SkeletonStatus>
  )
}

export function WorkspaceSkeleton() {
  return (
    <div className="flex h-dvh min-h-0 overflow-hidden bg-background">
      <div className="hidden w-[226px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex xl:w-[248px]">
        <div className="flex h-[68px] shrink-0 items-center px-5">
          <Brand />
        </div>
        <div className="space-y-2 px-3">
          <Skeleton className="mb-3 h-9 rounded-lg" />
          <Skeleton className="mb-5 h-9 rounded-lg" />
          <SkeletonList count={4}>{() => <Skeleton className="mx-2.5 my-4 w-28" />}</SkeletonList>
        </div>
        <div className="mx-3 mt-4 space-y-2 border-t border-sidebar-border pt-5">
          <Skeleton className="mx-2.5 h-3 w-16" />
          <SkeletonList count={5}>{(index) => <Skeleton className={cn('mx-2.5 my-4', index % 2 ? 'w-24' : 'w-36')} />}</SkeletonList>
        </div>
      </div>
      <main className="flex min-w-0 flex-1 flex-col">
        <div className="shrink-0 border-b">
          <div className="panel-header border-none">
            <Hash aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            <Skeleton className="h-5 w-36" />
            <Skeleton className="ml-auto h-9 w-28 rounded-lg" />
          </div>
          <div className="flex h-10 items-start gap-6 px-4 pt-2 sm:px-6">
            <Skeleton className="w-24" />
            <Skeleton className="w-16" />
          </div>
        </div>
        <MessagesSkeleton className="min-h-0 flex-1 overflow-hidden" />
        <div className="safe-bottom shrink-0 px-4 sm:px-6">
          <Skeleton className="h-28 rounded-xl" />
        </div>
      </main>
    </div>
  )
}
