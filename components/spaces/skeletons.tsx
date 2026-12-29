import { LayoutGrid } from 'lucide-react'

import { Skeleton, SkeletonList, SkeletonRow, SkeletonStatus } from '@/components/skeleton'
import { PanelHeader } from '@/components/t-board/panel-header'
import { SidebarSkeleton } from '@/components/t-board/sidebar'
import { WorkspaceFrame } from '@/components/t-board/workspace-frame'
import { Panel } from '@/components/ui/panel'
import { cn } from '@/lib/utils'

import { PARTICIPANT_ROW } from './layouts'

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
    <div className="space-y-4">
      <Skeleton className="h-4 w-56" />
      <Skeleton className="h-10 w-80 max-w-full rounded-lg" />
      <Panel>
        <SkeletonList count={4}>
          {(index) => (
            <div className={cn('space-y-2.5 px-4 py-3.5 sm:px-5', index > 0 && 'border-t')}>
              <Skeleton className="h-3 w-36" />
              <Skeleton className={index % 2 ? 'h-4 w-3/4' : 'h-4 w-1/2'} />
              <Skeleton className="h-3 w-44" />
            </div>
          )}
        </SkeletonList>
      </Panel>
    </div>
  </SkeletonStatus>
)

export const SpacesSkeleton = () => (
  <WorkspaceFrame banner={null} sidebar={<SidebarSkeleton />}>
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PanelHeader title="Home" icon={LayoutGrid} />
      <div className="scroll-pane">
        <div className="mx-auto w-full max-w-[920px] px-4 py-5 sm:px-7 sm:py-6">
          <OverviewSkeleton />
        </div>
      </div>
    </main>
  </WorkspaceFrame>
)
