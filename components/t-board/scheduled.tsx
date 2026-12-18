import Link from 'next/link'
import { CalendarClock, Paperclip } from 'lucide-react'
import { channelPath, SCHEDULED_PATH, threadIn } from '@/lib/channels/routes'
import { repeatName } from '@/lib/messages/repeats'
import type { Schedule } from '@/lib/messages/schedules'
import { CancelScheduleButton } from './cancel-schedule-button'
import { Empty } from './empty'
import { LocalDateTime } from './local-date-time'
import { ThreadLink } from './thread-link'

export function Scheduled({ schedules }: { schedules: Schedule[] }) {
  return (
    <div className="scroll-pane">
      <div className="mx-auto max-w-[930px] px-4 py-5 sm:px-7">
        {!schedules.length ? (
          <div className="pt-[12vh]">
            <Empty icon={CalendarClock} title="Nessun invio in programma" />
          </div>
        ) : (
          schedules.map((schedule) => (
            <article key={schedule.id} className="flex gap-4 border-t py-5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="font-semibold">
                    <LocalDateTime value={schedule.next} />
                  </span>
                  {schedule.everyMs && <span className="subtle">{repeatName(schedule.everyMs)}</span>}
                  {schedule.thread ? (
                    <ThreadLink
                      id={schedule.thread}
                      href={threadIn(SCHEDULED_PATH, schedule.thread)}
                      className="font-medium text-primary hover:underline">
                      Risposta in #{schedule.channel}
                    </ThreadLink>
                  ) : (
                    <Link className="font-medium text-primary hover:underline" href={channelPath(schedule.channel)}>
                      #{schedule.channel}
                    </Link>
                  )}
                </div>
                <p className="mt-2 line-clamp-4 text-[15px] wrap-anywhere whitespace-pre-wrap">{schedule.text}</p>
                {schedule.files > 0 && (
                  <span className="subtle mt-2 flex items-center gap-1">
                    <Paperclip size={14} />
                    {schedule.files}
                  </span>
                )}
              </div>
              <CancelScheduleButton
                id={schedule.id}
                next={schedule.next}
                channel={schedule.channel}
                repeats={Boolean(schedule.everyMs)}
              />
            </article>
          ))
        )}
      </div>
    </div>
  )
}
