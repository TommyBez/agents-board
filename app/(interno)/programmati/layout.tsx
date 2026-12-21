import type { Metadata } from 'next'
import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { PageHeader } from '@/components/t-board/panel-header'
import { ScheduledSection } from '@/components/t-board/routes/scheduled-section'
import { ScheduledSkeleton } from '@/components/t-board/skeletons'
import { ViewGrid, ViewMain } from '@/components/t-board/view-frame'

export const metadata: Metadata = { title: 'Programmati — T-Board' }

export default function ScheduledLayout({ children }: { children: ReactNode }) {
  return (
    <ViewGrid header={<PageHeader page="programmati" />}>
      <ViewMain>
        <Suspense fallback={<ScheduledSkeleton />}>
          <ScheduledSection />
        </Suspense>
      </ViewMain>
      {children}
    </ViewGrid>
  )
}
