import 'server-only'
import { CalendarClock } from 'lucide-react'

import { schedules } from '@/app/(interno)/workspace'

import { Empty } from './empty'
import { ScheduleRow } from './schedule-row'

export const Scheduled = async () => {
  const pending = await schedules()
  return (
    <div className="scroll-pane">
      <div className="mx-auto max-w-[930px] px-4 py-5 sm:px-7">
        {pending.length ? (
          pending.map((schedule) => <ScheduleRow key={schedule.id} {...schedule} />)
        ) : (
          <div className="pt-[12vh]">
            <Empty icon={CalendarClock} title="Nessun invio in programma" />
          </div>
        )}
      </div>
    </div>
  )
}
