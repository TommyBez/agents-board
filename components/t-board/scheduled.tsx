'use client'

import Link from 'next/link'
import { useState } from 'react'
import { toast } from '@ui-sdk/react/toast'
import { CalendarClock, Paperclip, Trash2 } from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { channelPath } from '@/lib/channels/routes'
import { repeatName } from '@/lib/messages/repeats'
import type { Schedule } from '@/lib/workspace'
import { useDates } from './dates'
import { useMutations } from './mutations'
import { useRoute } from './navigation'
import { PanelHeader } from './panel-header'
import { RowsSkeleton } from './skeletons'
import { Empty } from './ui'
import { useSchedules } from './workspace-data'

export function Scheduled() {
  const { data, error, mutate } = useSchedules()
  const { openThread } = useRoute()
  const { cancelScheduledMessage } = useMutations()
  const [removing, setRemoving] = useState<Schedule | null>(null)
  const { fullDate } = useDates()
  return (
    <>
      <PanelHeader view="programmati" />
      <div className="scroll-pane">
        <div className="mx-auto max-w-[930px] px-4 py-5 sm:px-7">
          {data === null || error ? (
            <ErrorNote error="Non riesco a caricare gli invii." retry={() => void mutate()} />
          ) : !data ? (
            <RowsSkeleton count={3} label="Caricamento degli invii programmati…" />
          ) : !data.length ? (
            <div className="pt-[12vh]">
              <Empty icon={CalendarClock} title="Nessun invio in programma" />
            </div>
          ) : (
            <>
              {data.map((schedule) => (
                <article key={schedule.id} className="flex gap-4 border-t py-5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      <span className="font-semibold">{fullDate(schedule.next)}</span>
                      {schedule.everyMs && <span className="subtle">{repeatName(schedule.everyMs)}</span>}
                      {schedule.thread ? (
                        <button className="font-medium text-primary hover:underline" onClick={() => openThread(schedule.thread)}>
                          Risposta in #{schedule.channel}
                        </button>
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
                  <button
                    className="icon-btn"
                    type="button"
                    title="Annulla invio"
                    aria-label="Annulla invio"
                    onClick={() => setRemoving(schedule)}
                  >
                    <Trash2 />
                  </button>
                </article>
              ))}
            </>
          )}
        </div>
      </div>
      {removing && (
        <ConfirmDialog
          title="Annullare l’invio?"
          confirm="Annulla invio"
          cancel="Indietro"
          onConfirm={() => cancelScheduledMessage(removing.id)}
          onDone={() => toast('Invio annullato')}
          onClose={() => setRemoving(null)}
        >
          Il messaggio previsto per il {fullDate(removing.next)} in #{removing.channel} verrà eliminato
          {removing.everyMs ? ' insieme a tutte le ripetizioni future' : ''}.
        </ConfirmDialog>
      )}
    </>
  )
}
