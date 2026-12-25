import type { ComponentProps, ReactNode } from 'react'

import { Skeleton, SkeletonList, SkeletonRow, SkeletonStatus } from '@/components/skeleton'
import { cn } from '@/lib/utils'

import { INBOX_ROW, MESSAGE_ROW, ROW_LIST, TASK_ROW } from './row-layout'
import type { MessagePlace } from './row-layout'

const LINES = ['w-11/12', 'w-2/3', 'w-4/5', 'w-1/2', 'w-3/4']
const lineAt = (index: number) => LINES[index % LINES.length]

interface RowsProps extends Omit<ComponentProps<typeof SkeletonStatus>, 'children'>, ComponentProps<typeof SkeletonList> {}

const Rows = ({ count, children, ...status }: RowsProps) => (
  <SkeletonStatus {...status}>
    <SkeletonList count={count}>{children}</SkeletonList>
  </SkeletonStatus>
)

interface MessagesSkeletonProps {
  place: MessagePlace
  count?: number
  className?: string
}

export const MessagesSkeleton = ({ place, count = 6, className }: MessagesSkeletonProps) => (
  <Rows className={cn('py-3', className)} count={count} label="Caricamento dei messaggi…">
    {(index) => (
      <SkeletonRow className={MESSAGE_ROW[place]} lines={['w-32', lineAt(index), ...(index % 2 === 0 ? [lineAt(index + 1)] : [])]} />
    )}
  </Rows>
)

const ListSkeleton = ({ className, count, label }: { className: string; count: number; label: string }) => (
  <div className="scroll-pane">
    <div className={cn('mx-auto px-4 py-5 sm:px-7', className)}>
      <Rows className={ROW_LIST} count={count} label={label}>
        {(index) => <SkeletonRow className={INBOX_ROW} lines={['h-3 w-28', lineAt(index), 'h-3 w-40 max-w-full']} />}
      </Rows>
    </div>
  </div>
)

export const InboxSkeleton = () => <ListSkeleton className="max-w-[980px]" count={5} label="Caricamento della posta…" />

export const ScheduledSkeleton = () => <ListSkeleton className="max-w-[930px]" count={3} label="Caricamento degli invii programmati…" />

export const TaskBoardSkeleton = () => (
  <div className="scroll-pane">
    <div className="page">
      <Rows className={ROW_LIST} count={6} label="Caricamento dei task…">
        {(index) => (
          <div className={TASK_ROW}>
            <Skeleton className="h-5 w-20 shrink-0" />
            <div className="min-w-0 flex-1">
              <Skeleton className={lineAt(index)} />
            </div>
            <Skeleton className="w-36 shrink-0" />
          </div>
        )}
      </Rows>
    </div>
  </div>
)

export const SummarySkeleton = () => (
  <SkeletonStatus className="space-y-3" label="Caricamento dei task…">
    <Skeleton className="mb-5 h-1.5 rounded-full" />
    <Skeleton className="h-24 rounded-xl" />
    <Skeleton className="h-24 rounded-xl" />
  </SkeletonStatus>
)

export const ResultsSkeleton = () => (
  <Rows className="space-y-4 p-3" count={3} label="Cerco nei messaggi…">
    {(index) => (
      <div className="space-y-2">
        <Skeleton className="h-3 w-32" />
        <Skeleton className={LINES[index]} />
      </div>
    )}
  </Rows>
)

export const ChannelsSkeleton = () => (
  <Rows count={3} label="Caricamento dei canali…">
    {(index) => (
      <div className="flex min-h-9 items-center px-2.5">
        <Skeleton className={index % 2 ? 'w-24' : 'w-36'} />
      </div>
    )}
  </Rows>
)

export const PeopleSkeleton = () => (
  <Rows count={3} label="Caricamento dei partecipanti…">
    {(index) => (
      <div className="flex min-h-9 items-center gap-2.5 px-2.5">
        <Skeleton className="size-6 shrink-0 rounded-lg" />
        <Skeleton className={index % 2 ? 'w-20' : 'w-28'} />
      </div>
    )}
  </Rows>
)

export const ChannelTabsSkeleton = () => (
  <SkeletonStatus className="flex h-10 items-start gap-6 px-4 pt-2 sm:px-6" label="Caricamento del canale…">
    <Skeleton className="w-24" />
    <Skeleton className="w-16" />
  </SkeletonStatus>
)

export const ChannelActionsSkeleton = () => (
  <SkeletonStatus className="flex" label="Caricamento delle azioni del canale…">
    <Skeleton className="mx-1 size-8 rounded-lg" />
  </SkeletonStatus>
)

export const ComposerSkeleton = () => (
  <SkeletonStatus className="safe-bottom shrink-0 px-4 sm:px-6" label="Caricamento del campo di scrittura…">
    <Skeleton className="h-28 rounded-xl" />
  </SkeletonStatus>
)

export const ThreadSkeleton = ({ close }: { close?: ReactNode }) => (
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

export const AccountSkeleton = () => (
  <SkeletonStatus className="flex min-h-[52px] items-center gap-2.5 py-1.5 pr-3 pl-2" label="Caricamento dell’account…">
    <Skeleton className="size-9 shrink-0 rounded-full" />
    <Skeleton className="w-28" />
  </SkeletonStatus>
)
