import { Hash } from 'lucide-react'
import { Brand } from '@/components/brand'
import { Skeleton, SkeletonList, SkeletonRow, SkeletonStatus } from '@/components/skeleton'
import { LANES } from '@/lib/tasks/state'
import { cn } from '@/lib/utils'
import { INBOX_ROW, KANBAN, KANBAN_LANE, MESSAGE_ROW, ROW_LIST, TASK_ROW, type MessagePlace } from './row-layout'
import { SidebarHeader, WorkspaceFrame } from './workspace-frame'

const LINES = ['w-11/12', 'w-2/3', 'w-4/5', 'w-1/2', 'w-3/4']

interface MessagesSkeletonProps {
  place: MessagePlace
  count?: number
  className?: string
}

export function MessagesSkeleton({ place, count = 6, className }: MessagesSkeletonProps) {
  return (
    <SkeletonStatus className={cn('py-3', className)} label="Caricamento dei messaggi…">
      <SkeletonList count={count}>
        {(index) => (
          <SkeletonRow className={MESSAGE_ROW[place]}>
            <Skeleton className="w-32" />
            <Skeleton className={LINES[index % LINES.length]} />
            {index % 2 === 0 && <Skeleton className={LINES[(index + 1) % LINES.length]} />}
          </SkeletonRow>
        )}
      </SkeletonList>
    </SkeletonStatus>
  )
}

export function RowsSkeleton({ count = 5, label }: { count?: number; label: string }) {
  return (
    <SkeletonStatus className={ROW_LIST} label={label}>
      <SkeletonList count={count}>
        {(index) => (
          <SkeletonRow className={INBOX_ROW}>
            <Skeleton className="h-3 w-28" />
            <Skeleton className={LINES[index % LINES.length]} />
            <Skeleton className="h-3 w-40 max-w-full" />
          </SkeletonRow>
        )}
      </SkeletonList>
    </SkeletonStatus>
  )
}

export function TasksSkeleton({ layout }: { layout: 'list' | 'kanban' }) {
  if (layout === 'kanban')
    return (
      <SkeletonStatus className={KANBAN} label="Caricamento dei task…">
        {LANES.map(({ id }, column) => (
          <div key={id} className={KANBAN_LANE}>
            <Skeleton className="mb-4 w-24" />
            {Array.from({ length: 3 - (column % 2) }, (_, index) => (
              <Skeleton key={index} className="h-28 rounded-xl" />
            ))}
          </div>
        ))}
      </SkeletonStatus>
    )
  return (
    <SkeletonStatus className={ROW_LIST} label="Caricamento dei task…">
      <SkeletonList count={6}>
        {(index) => (
          <div className={TASK_ROW}>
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
          <SkeletonRow className="p-3">
            <Skeleton className={index % 2 ? 'w-28' : 'w-40'} />
            <Skeleton className="h-3 w-24" />
          </SkeletonRow>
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
    <WorkspaceFrame
      sidebar={
        <>
          <SidebarHeader>
            <Brand />
          </SidebarHeader>
          <div className="space-y-2 px-3">
            <Skeleton className="mb-3 h-9 rounded-lg" />
            <Skeleton className="mb-5 h-9 rounded-lg" />
            <SkeletonList count={4}>{() => <Skeleton className="mx-2.5 my-4 w-28" />}</SkeletonList>
          </div>
          <div className="mx-3 mt-4 space-y-2 border-t border-sidebar-border pt-5">
            <Skeleton className="mx-2.5 h-3 w-16" />
            <SkeletonList count={5}>{(index) => <Skeleton className={cn('mx-2.5 my-4', index % 2 ? 'w-24' : 'w-36')} />}</SkeletonList>
          </div>
        </>
      }
      main={
        <>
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
          <MessagesSkeleton place="feed" className="min-h-0 flex-1 overflow-hidden" />
          <div className="safe-bottom shrink-0 px-4 sm:px-6">
            <Skeleton className="h-28 rounded-xl" />
          </div>
        </>
      }
    />
  )
}
