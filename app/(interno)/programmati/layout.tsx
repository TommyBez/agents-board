import type { Metadata } from 'next'

import { PAGES } from '@/components/t-board/destinations'
import { Empty } from '@/components/t-board/empty'
import { PanelHeader } from '@/components/t-board/panel-header'
import { ScheduleRow } from '@/components/t-board/schedule-row'
import { ScheduledSkeleton } from '@/components/t-board/skeletons'
import { ViewGrid, ViewMain } from '@/components/t-board/view-frame'

import { schedules } from '../workspace'

export const metadata: Metadata = { title: 'Programmati — T-Board' }

export default function ScheduledLayout({ children }: LayoutProps<'/programmati'>) {
  return (
    <ViewGrid header={<PanelHeader {...PAGES.programmati} />}>
      <ViewMain fallback={<ScheduledSkeleton />}>
        {schedules().then((pending) => (
          <div className="scroll-pane">
            <div className="mx-auto max-w-[930px] px-4 py-5 sm:px-7">
              {pending.length ? (
                pending.map((schedule) => <ScheduleRow key={schedule.id} {...schedule} />)
              ) : (
                <div className="pt-[12vh]">
                  <Empty icon={PAGES.programmati.icon} title="Nessun invio in programma" />
                </div>
              )}
            </div>
          </div>
        ))}
      </ViewMain>
      {children}
    </ViewGrid>
  )
}
