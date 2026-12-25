import { Skeleton, SkeletonLines, SkeletonList, SkeletonRow, SkeletonStatus } from '@/components/skeleton'
import { cn } from '@/lib/utils'

import { Frame, TopBarSkeleton } from './frame'
import {
  CONVERSATION,
  DirectoryLayout,
  FeedLayout,
  Panel,
  PARTICIPANT_ROW,
  PERSON_ROW,
  REQUEST_ROW,
  SPACE_ROW,
  ThreadColumn,
  TOOLBAR,
} from './layouts'

const RequestRowsSkeleton = () => (
  <div className="divide-y">
    <SkeletonList count={4}>
      {(index) => (
        <SkeletonRow
          className={REQUEST_ROW}
          avatar="max-sm:hidden"
          lines={['h-3 w-36', index % 2 ? 'h-4 w-3/4' : 'h-4 w-1/2', 'h-3 w-24']}
        />
      )}
    </SkeletonList>
  </div>
)

export const RequestListSkeleton = ({ label }: { label: string }) => (
  <SkeletonStatus label={label}>
    <RequestRowsSkeleton />
  </SkeletonStatus>
)

export const FeedSkeleton = () => (
  <SkeletonStatus label="Caricamento delle richieste…">
    <FeedLayout aside={<Skeleton className="hidden h-56 rounded-2xl lg:block" />}>
      <Skeleton className="h-9 w-40" />
      <Panel>
        <SkeletonLines className={cn('space-y-4', TOOLBAR)} lines={['h-8', 'h-6 w-2/3']} />
        <RequestRowsSkeleton />
      </Panel>
    </FeedLayout>
  </SkeletonStatus>
)

export const ConversationSkeleton = () => (
  <SkeletonStatus label="Caricamento della conversazione…">
    <Panel className={cn('space-y-7', CONVERSATION)}>
      <SkeletonList count={3}>{(index) => <SkeletonRow lines={['w-40', 'w-11/12', index % 2 ? 'w-1/2' : 'w-2/3']} />}</SkeletonList>
    </Panel>
  </SkeletonStatus>
)

export const ThreadSkeleton = () => (
  <ThreadColumn>
    <SkeletonLines className="flex min-h-8 items-center" lines={['w-28']} />
    <ConversationSkeleton />
  </ThreadColumn>
)

export const DirectorySkeleton = () => (
  <>
    <SkeletonStatus label="Caricamento di persone e agenti…" lines={['mt-3 mb-7 w-96 max-w-full']} />
    <DirectoryLayout>
      <SkeletonList count={2}>
        {() => (
          <Panel>
            <SkeletonLines className="border-b p-5" lines={['h-[18px] w-24']} />
            <SkeletonRow className={PERSON_ROW} lines={['w-36', 'h-3 w-48 max-w-full']} />
          </Panel>
        )}
      </SkeletonList>
    </DirectoryLayout>
  </>
)

export const ParticipantsSkeleton = () => (
  <SkeletonStatus label="Caricamento dei partecipanti…">
    <Panel>
      <SkeletonLines className={cn('border-b', PARTICIPANT_ROW)} lines={['h-[18px] w-32']} />
      <div className="divide-y">
        <SkeletonList count={2}>{() => <SkeletonRow className={PARTICIPANT_ROW} lines={['w-48 max-w-full', 'h-3 w-32']} />}</SkeletonList>
      </div>
    </Panel>
  </SkeletonStatus>
)

export const SpacesSkeleton = () => (
  <Frame header={<TopBarSkeleton />}>
    <SkeletonStatus label="Caricamento degli spazi…">
      <Skeleton className="mb-7 h-9 w-44" />
      <Panel className="max-w-2xl divide-y">
        <SkeletonList count={4}>
          {() => <SkeletonRow className={SPACE_ROW} avatar="size-10 rounded-xl" lines={['w-36', 'h-3 w-24']} />}
        </SkeletonList>
      </Panel>
    </SkeletonStatus>
  </Frame>
)
