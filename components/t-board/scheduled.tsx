import { CalendarClock, Paperclip } from 'lucide-react'
import Link from 'next/link'

import { repeatName } from '@/lib/messages/repeats'
import type { Schedule } from '@/lib/messages/schedules'
import { channelPath, scheduledPath, threadIn } from '@/lib/spaces/routes'

import { CancelScheduleButton } from './cancel-schedule-button'
import { Empty } from './empty'
import { LocalDateTime } from './local-date-time'
import { ScheduleControls } from './schedule-controls'
import { ThreadLink } from './thread-link'

export const Scheduled = ({ space, schedules }: { space: string; schedules: Schedule[] }) => (
  <div className="scroll-pane">
    <div className="mx-auto max-w-[930px] px-4 py-5 sm:px-7">
      {schedules.length ? (
        schedules.map((schedule) => (
          <article
            key={schedule.id}
            className="has-[a[aria-current=true]]:bg-accent/65 flex flex-col gap-2 border-t py-5 sm:flex-row sm:gap-4"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="font-semibold">
                  <LocalDateTime value={schedule.next} />
                </span>
                {schedule.everyMs !== null && <span className="subtle">{repeatName(schedule.everyMs)}</span>}
                {schedule.thread === null ? (
                  <Link className="text-primary font-medium hover:underline" href={channelPath(space, schedule.channel)}>
                    #{schedule.channel}
                  </Link>
                ) : (
                  <ThreadLink
                    id={schedule.thread}
                    href={threadIn(scheduledPath(space), schedule.thread)}
                    className="text-primary font-medium hover:underline"
                  >
                    Risposta in #{schedule.channel}
                  </ThreadLink>
                )}
              </div>
              <p className="mt-2 text-[15px] wrap-anywhere whitespace-pre-wrap">{schedule.text}</p>
              {schedule.files.length > 0 && (
                <span className="subtle mt-2 flex items-center gap-1 wrap-anywhere">
                  <Paperclip size={14} />
                  {schedule.files.join(', ')}
                </span>
              )}
            </div>
            <div className="flex items-start self-end sm:self-start">
              <ScheduleControls schedule={schedule} />
              <CancelScheduleButton id={schedule.id} next={schedule.next} channel={schedule.channel} repeats={Boolean(schedule.everyMs)} />
            </div>
          </article>
        ))
      ) : (
        <div className="pt-[12vh]">
          <Empty icon={CalendarClock} title="Nessun invio in programma" />
        </div>
      )}
    </div>
  </div>
)
