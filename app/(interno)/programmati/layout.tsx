import type { Metadata } from 'next'

import { PAGES } from '@/components/t-board/destinations'
import { PanelHeader } from '@/components/t-board/panel-header'
import { Scheduled } from '@/components/t-board/scheduled'
import { ScheduledSkeleton } from '@/components/t-board/skeletons'
import { ViewGrid, ViewMain } from '@/components/t-board/view-frame'

export const metadata: Metadata = { title: 'Programmati — T-Board' }

export default function ScheduledLayout({ children }: LayoutProps<'/programmati'>) {
  return (
    <ViewGrid header={<PanelHeader {...PAGES.programmati} />}>
      <ViewMain fallback={<ScheduledSkeleton />}>
        <Scheduled />
      </ViewMain>
      {children}
    </ViewGrid>
  )
}
