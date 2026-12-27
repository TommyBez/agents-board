import { Skeleton, SkeletonList, SkeletonRow, SkeletonStatus } from '@/components/skeleton'
import { Panel } from '@/components/ui/panel'
import { cn } from '@/lib/utils'

import { Frame, TopBarSkeleton } from './frame'
import { PARTICIPANT_ROW, SPACE_ROW, WideAsideLayout } from './layouts'

export const ParticipantsSkeleton = () => (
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

export const OverviewSkeleton = () => (
  <SkeletonStatus label="Caricamento delle tue attività…">
    <Panel>
      <div className="px-5 py-4 sm:px-6">
        <Skeleton className="h-[22px] w-24" />
      </div>
      <SkeletonList count={4}>
        {(index) => (
          <div className="space-y-2.5 border-t px-5 py-3.5 sm:px-6">
            <Skeleton className="h-3 w-36" />
            <Skeleton className={index % 2 ? 'h-4 w-3/4' : 'h-4 w-1/2'} />
            <Skeleton className="h-3 w-44" />
          </div>
        )}
      </SkeletonList>
    </Panel>
  </SkeletonStatus>
)

export const SpacesSkeleton = () => (
  <Frame header={<TopBarSkeleton />}>
    <Skeleton className="mb-7 h-9 w-52" />
    <WideAsideLayout
      aside={
        <SkeletonStatus label="Caricamento degli spazi…">
          <Panel className="divide-y">
            <SkeletonList count={3}>
              {() => (
                <SkeletonRow className={SPACE_ROW} avatar="size-10 rounded-xl">
                  <Skeleton className="w-36" />
                  <Skeleton className="h-3 w-24" />
                </SkeletonRow>
              )}
            </SkeletonList>
          </Panel>
        </SkeletonStatus>
      }
    >
      <OverviewSkeleton />
    </WideAsideLayout>
  </Frame>
)
