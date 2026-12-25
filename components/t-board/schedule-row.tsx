'use client'

import { toast } from '@ui-sdk/react/toast'
import { Paperclip, Trash2 } from 'lucide-react'
import Link from 'next/link'

import { ConfirmDialog, DialogButton } from '@/components/ui/dialog'
import { channelPath } from '@/lib/channels/routes'
import { cancelScheduledMessage } from '@/lib/messages/actions'
import { repeatName } from '@/lib/messages/repeats'
import type { Schedule } from '@/lib/messages/schedules'

import { useDates } from './dates'
import { ThreadLink } from './thread-link'

export const ScheduleRow = ({ id, channel, thread, text, next, everyMs, files }: Schedule) => {
  const { fullDate } = useDates()
  return (
    <article className="flex gap-4 border-t py-5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="font-semibold">
            <time dateTime={next}>{fullDate(next)}</time>
          </span>
          {everyMs !== null && <span className="subtle">{repeatName(everyMs)}</span>}
          {thread === null ? (
            <Link className="text-primary font-medium hover:underline" href={channelPath(channel)}>
              #{channel}
            </Link>
          ) : (
            <ThreadLink id={thread} className="text-primary font-medium hover:underline">
              Risposta in #{channel}
            </ThreadLink>
          )}
        </div>
        <p className="mt-2 line-clamp-4 text-[15px] wrap-anywhere whitespace-pre-wrap">{text}</p>
        {files > 0 && (
          <span className="subtle mt-2 flex items-center gap-1">
            <Paperclip size={14} />
            {files}
          </span>
        )}
      </div>
      <DialogButton
        icon={Trash2}
        title="Annulla invio"
        dialog={
          <ConfirmDialog
            title="Annullare l’invio?"
            confirm="Annulla invio"
            cancel="Indietro"
            action={async () => await cancelScheduledMessage(id)}
            onSuccess={() => {
              toast('Invio annullato')
            }}
          >
            Il messaggio previsto per il {fullDate(next)} in #{channel} verrà eliminato
            {everyMs !== null && ' insieme a tutte le ripetizioni future'}.
          </ConfirmDialog>
        }
      />
    </article>
  )
}
