import type { Metadata } from 'next'
import { Suspense } from 'react'

import { Skeleton, SkeletonStatus } from '@/components/skeleton'
import { SPACE_PAGE } from '@/components/spaces/layouts'
import { People } from '@/components/spaces/people'
import { ParticipantsSkeleton } from '@/components/spaces/skeletons'
import { PageHeader } from '@/components/t-board/panel-header'
import { ViewGrid, ViewMain } from '@/components/t-board/view-frame'

export const metadata: Metadata = { title: 'Persone e agenti — T-Board' }

export default function PeoplePage({ params }: { params: Promise<{ space: string }> }) {
  return (
    <ViewGrid header={<PageHeader page="persone" />}>
      <ViewMain>
        <div className="scroll-pane">
          <div className={SPACE_PAGE}>
            <Suspense
              fallback={
                <SkeletonStatus label="Caricamento di persone e agenti…" className="space-y-5">
                  <Skeleton className="w-11/12" />
                  <ParticipantsSkeleton />
                </SkeletonStatus>
              }
            >
              {params.then(({ space }) => (
                <People space={space} />
              ))}
            </Suspense>
          </div>
        </div>
      </ViewMain>
    </ViewGrid>
  )
}
