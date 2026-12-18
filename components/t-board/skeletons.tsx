import type { ReactNode } from 'react'
import { Skeleton, SkeletonList, SkeletonRow, SkeletonStatus } from '@/components/skeleton'
import { LANES } from '@/lib/tasks/state'
import { cn } from '@/lib/utils'
import { INBOX_ROW, KANBAN, KANBAN_LANE, MESSAGE_ROW, ROW_LIST, TASK_ROW, type MessagePlace } from './row-layout'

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

function RowsSkeleton({ count = 5, label }: { count?: number; label: string }) {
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

function TasksSkeleton({ layout }: { layout: 'list' | 'kanban' }) {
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

export function TaskBoardSkeleton() {
  return (
    <div className="scroll-pane">
      <div className="page">
        <TasksSkeleton layout="list" />
      </div>
    </div>
  )
}

export function InboxSkeleton() {
  return (
    <div className="scroll-pane">
      <div className="mx-auto max-w-[980px] px-4 py-5 sm:px-7">
        <RowsSkeleton label="Caricamento della posta…" />
      </div>
    </div>
  )
}

export function ScheduledSkeleton() {
  return (
    <div className="scroll-pane">
      <div className="mx-auto max-w-[930px] px-4 py-5 sm:px-7">
        <RowsSkeleton count={3} label="Caricamento degli invii programmati…" />
      </div>
    </div>
  )
}

export function SummarySkeleton() {
  return (
    <SkeletonStatus className="space-y-3" label="Caricamento dei task…">
      <Skeleton className="mb-5 h-1.5 rounded-full" />
      <Skeleton className="h-24 rounded-xl" />
      <Skeleton className="h-24 rounded-xl" />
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

export function PeopleSkeleton() {
  return (
    <SkeletonStatus label="Caricamento dei partecipanti…">
      <SkeletonList count={3}>
        {(index) => (
          <div className="flex min-h-9 items-center gap-2.5 px-2.5">
            <Skeleton className="size-6 shrink-0 rounded-lg" />
            <Skeleton className={index % 2 ? 'w-20' : 'w-28'} />
          </div>
        )}
      </SkeletonList>
    </SkeletonStatus>
  )
}

export function ChannelTabsSkeleton() {
  return (
    <SkeletonStatus className="flex h-10 items-start gap-6 px-4 pt-2 sm:px-6" label="Caricamento del canale…">
      <Skeleton className="w-24" />
      <Skeleton className="w-16" />
    </SkeletonStatus>
  )
}

export function ChannelActionsSkeleton() {
  return (
    <SkeletonStatus className="flex" label="Caricamento delle azioni del canale…">
      <Skeleton className="mx-1 size-8 rounded-lg" />
    </SkeletonStatus>
  )
}

export function ComposerSkeleton() {
  return (
    <SkeletonStatus className="safe-bottom shrink-0 px-4 sm:px-6" label="Caricamento del campo di scrittura…">
      <Skeleton className="h-28 rounded-xl" />
    </SkeletonStatus>
  )
}

export function ThreadSkeleton({ close }: { close?: ReactNode }) {
  return (
    <SkeletonStatus className="flex min-h-0 flex-1 flex-col overflow-hidden" label="Caricamento della conversazione…">
      <div className="panel-header gap-2 sm:px-4">
        <div className="min-w-0 flex-1">
          <Skeleton className="h-5 w-32" />
        </div>
        {close}
      </div>
      <MessagesSkeleton place="thread" count={4} />
    </SkeletonStatus>
  )
}

export function AccountSkeleton() {
  return (
    <SkeletonStatus className="flex min-h-[52px] items-center gap-2.5 py-1.5 pr-3 pl-2" label="Caricamento dell’account…">
      <Skeleton className="size-9 shrink-0 rounded-full" />
      <Skeleton className="w-28" />
    </SkeletonStatus>
  )
}
