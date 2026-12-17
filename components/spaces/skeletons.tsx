import { Skeleton, SkeletonList, SkeletonRow, SkeletonStatus } from '@/components/skeleton'
import { cn } from '@/lib/utils'
import { Frame, FrameHeaderSkeleton } from './frame'
import {
  AccessLayout,
  CONVERSATION,
  DirectoryLayout,
  FeedLayout,
  PARTICIPANT_ROW,
  PERSON_ROW,
  REQUEST_ROW,
  SPACE_ROW,
  ThreadColumn,
  TOOLBAR,
} from './layouts'
import { Panel } from './panel'

export function RequestRowsSkeleton() {
  return (
    <div className="divide-y">
      <SkeletonList count={4}>
        {(index) => (
          <SkeletonRow className={REQUEST_ROW} avatar="max-sm:hidden">
            <Skeleton className="h-3 w-36" />
            <Skeleton className={index % 2 ? 'h-4 w-3/4' : 'h-4 w-1/2'} />
            <Skeleton className="h-3 w-24" />
          </SkeletonRow>
        )}
      </SkeletonList>
    </div>
  )
}

export function FeedSkeleton() {
  return (
    <SkeletonStatus label="Caricamento delle richieste…">
      <FeedLayout aside={<Skeleton className="hidden h-56 rounded-2xl lg:block" />}>
        <Skeleton className="h-9 w-40" />
        <Panel>
          <div className={cn('space-y-4', TOOLBAR)}>
            <Skeleton className="h-8" />
            <Skeleton className="h-6 w-2/3" />
          </div>
          <RequestRowsSkeleton />
        </Panel>
      </FeedLayout>
    </SkeletonStatus>
  )
}

export function ConversationSkeleton() {
  return (
    <SkeletonStatus label="Caricamento della conversazione…">
      <Panel className={cn('space-y-7', CONVERSATION)}>
        <SkeletonList count={3}>
          {(index) => (
            <SkeletonRow>
              <Skeleton className="w-40" />
              <Skeleton className="w-11/12" />
              <Skeleton className={index % 2 ? 'w-1/2' : 'w-2/3'} />
            </SkeletonRow>
          )}
        </SkeletonList>
      </Panel>
    </SkeletonStatus>
  )
}

export function ThreadSkeleton() {
  return (
    <ThreadColumn>
      <div className="flex min-h-8 items-center">
        <Skeleton className="w-28" />
      </div>
      <ConversationSkeleton />
    </ThreadColumn>
  )
}

export function DirectorySkeleton() {
  return (
    <DirectoryLayout
      intro={
        <SkeletonStatus label="Caricamento di persone e agenti…">
          <Skeleton className="mt-3 mb-7 w-96 max-w-full" />
        </SkeletonStatus>
      }
    >
      <SkeletonList count={2}>
        {() => (
          <Panel>
            <div className="border-b p-5">
              <Skeleton className="h-[18px] w-24" />
            </div>
            <SkeletonRow className={PERSON_ROW}>
              <Skeleton className="w-36" />
              <Skeleton className="h-3 w-48 max-w-full" />
            </SkeletonRow>
          </Panel>
        )}
      </SkeletonList>
    </DirectoryLayout>
  )
}

export function ParticipantsSkeleton() {
  return (
    <Panel>
      <div className={cn('border-b', PARTICIPANT_ROW)}>
        <Skeleton className="h-[18px] w-32" />
      </div>
      <div className="divide-y">
        <SkeletonList count={2}>
          {() => (
            <SkeletonRow className={PARTICIPANT_ROW}>
              <Skeleton className="w-48 max-w-full" />
              <Skeleton className="h-3 w-32" />
            </SkeletonRow>
          )}
        </SkeletonList>
      </div>
    </Panel>
  )
}

export function AccessSkeleton() {
  return (
    <SkeletonStatus label="Caricamento degli accessi…">
      <div className="mb-6 space-y-3">
        <Skeleton className="w-16" />
        <Skeleton className="h-8 w-52" />
      </div>
      <AccessLayout aside={<Skeleton className="h-64 rounded-2xl" />}>
        <Skeleton className="h-40 rounded-2xl" />
        <ParticipantsSkeleton />
      </AccessLayout>
    </SkeletonStatus>
  )
}

export function SpacesSkeleton() {
  return (
    <Frame header={<FrameHeaderSkeleton />}>
      <SkeletonStatus label="Caricamento degli spazi…">
        <Skeleton className="mb-7 h-9 w-44" />
        <Panel className="max-w-2xl divide-y">
          <SkeletonList count={4}>
            {() => (
              <SkeletonRow className={SPACE_ROW} avatar="size-10 rounded-xl">
                <Skeleton className="w-36" />
                <Skeleton className="h-3 w-24" />
              </SkeletonRow>
            )}
          </SkeletonList>
        </Panel>
      </SkeletonStatus>
    </Frame>
  )
}
