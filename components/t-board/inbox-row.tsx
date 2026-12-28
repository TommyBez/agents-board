'use client'

import { toast } from '@ui-sdk/react/toast'
import { AlarmClock, AlarmClockOff, Archive, CalendarClock, CalendarDays, Clock, Mail, MailOpen } from 'lucide-react'
import { useOptimistic, useTransition } from 'react'

import { attempt } from '@/components/ui/action-form'
import { Avatar } from '@/components/ui/avatar'
import { updateInbox } from '@/lib/inbox/actions'
import { changedRow, inboxPreview, isUnread } from '@/lib/inbox/model'
import type { InboxChange, InboxRow as Row, InboxView } from '@/lib/inbox/model'
import { viaPerson } from '@/lib/mentions'
import { inboxPath, threadIn } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'

import { useDates } from './dates'
import { tomorrow } from './format'
import { keptUnread } from './kept-unread'
import { INBOX_ROW } from './row-layout'
import { ThreadLink } from './thread-link'
import { Options } from './ui'
import { useSpace } from './use-space'

const REASONS = [
  ['mention', 'Menzione'],
  ['added', 'Salvato'],
  ['task', 'Task'],
  ['thread', 'Risposta'],
  ['channel', 'Canale seguito'],
] as const

const UNREAD_TASKS = { ready: 'Pronto per te', assigned: 'Assegnato a te' }

const kindOf = ({ unreadTask, reasons }: Row) =>
  unreadTask ? UNREAD_TASKS[unreadTask] : REASONS.find(([key]) => reasons.includes(key))?.[1]

interface InboxRowProps {
  row: Row
  view: InboxView
  onChanged?: (row: Row, change: InboxChange) => void
}

export const InboxRow = ({ row, view, onChanged }: InboxRowProps) => {
  const space = useSpace()
  const [pending, start] = useTransition()
  const { fullDate, shortDate } = useDates()
  const [shown, apply] = useOptimistic({ unread: isUnread(row), snoozed: row.snoozed, gone: false }, (state, change: InboxChange) =>
    changedRow(state, change, view)
  )
  const preview = inboxPreview(row)
  const { author } = preview
  const { unread, snoozed } = shown
  const kind = kindOf(row)
  const change = (input: InboxChange) => {
    if (input.action === 'unread') {
      keptUnread.add(row.id)
    } else {
      keptUnread.delete(row.id)
    }
    start(async () => {
      apply(input)
      const result = await attempt(async () => await updateInbox({ space, ...input }))
      if (result.ok) {
        onChanged?.(row, input)
        if (input.action === 'remove' || input.action === 'snooze') {
          const removed = input.action === 'remove'
          toast(removed ? 'Rimosso dalla posta' : 'Conversazione posticipata', {
            action: {
              label: removed ? 'Riaggiungi' : 'Annulla',
              onAction: async () => {
                const undo: InboxChange = { id: row.id, action: removed ? 'add' : 'unsnooze' }
                const outcome = await attempt(async () => await updateInbox({ space, ...undo }))
                if (outcome.ok) {
                  onChanged?.(row, undo)
                } else {
                  toast(outcome.error)
                }
              },
            },
          })
        }
      } else {
        toast(result.error)
      }
    })
  }
  const snooze = (date: Date) => {
    change({ action: 'snooze', id: row.id, until: date.toISOString() })
  }
  const title = unread ? 'Segna come letto' : 'Segna come da leggere'
  if (shown.gone) {
    return null
  }
  return (
    <article
      className={cn(
        'group hover:bg-muted/70 has-[>a[aria-current=true]]:bg-accent/65 relative flex flex-wrap items-center gap-x-3',
        INBOX_ROW
      )}
    >
      <ThreadLink
        id={row.id}
        href={threadIn(
          inboxPath(space, view),
          row.id,
          row.unreadFrom !== null && row.id === row.thread ? { unread: row.unreadFrom } : undefined
        )}
        className="flex min-w-0 flex-1 items-start gap-3 text-left"
      >
        <span className="relative mt-0.5 flex shrink-0">
          <Avatar {...author} />
          {unread && (
            <span className="bg-primary absolute -top-0.5 -right-0.5 size-3 rounded-full border-2 border-white">
              <span className="sr-only">Da leggere</span>
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
            <span className="font-medium">#{row.first.channel}</span>
            {kind !== undefined && (
              <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-medium', unread ? 'bg-accent text-primary' : 'bg-secondary')}>
                {kind}
              </span>
            )}
            <time className="ml-auto" dateTime={row.at} title={fullDate(row.at)}>
              {shortDate(row.at)}
            </time>
          </span>
          <span className={cn('line-clamp-2 text-[15px] wrap-anywhere', unread ? 'font-semibold' : 'font-medium')}>
            {preview.text || 'Messaggio rimosso'}
          </span>
          <span className="text-muted-foreground truncate text-sm">
            {author.name}
            {author.via !== undefined && ` ${viaPerson(author.via)}`}
            {preview.context !== null && ` · ${preview.context}`}
          </span>
          {snoozed !== null && (
            <span className="text-primary mt-1 flex items-center gap-1 text-xs">
              <Clock size={13} />
              {fullDate(snoozed)}
            </span>
          )}
        </span>
      </ThreadLink>
      <div className="ml-auto flex basis-full justify-end gap-0.5 pt-1 sm:basis-auto sm:pt-0 sm:pl-2">
        <button
          type="button"
          className="icon-btn"
          disabled={pending}
          title={title}
          aria-label={title}
          onClick={() => {
            change({ id: row.id, action: unread ? 'read' : 'unread' })
          }}
        >
          {unread ? <MailOpen /> : <Mail />}
        </button>
        {snoozed === null ? (
          <Options
            disabled={pending}
            title="Posticipa"
            items={[
              {
                title: 'Tra un’ora',
                icon: Clock,
                handleSelect: () => {
                  snooze(new Date(Date.now() + 3_600_000))
                },
              },
              {
                title: 'Domani alle 9',
                icon: CalendarDays,
                handleSelect: () => {
                  snooze(tomorrow())
                },
              },
              {
                title: 'Tra una settimana',
                icon: CalendarClock,
                handleSelect: () => {
                  snooze(new Date(Date.now() + 7 * 86_400_000))
                },
              },
            ]}
          >
            <AlarmClock />
          </Options>
        ) : (
          <button
            type="button"
            className="icon-btn"
            disabled={pending}
            aria-label="Riporta in posta"
            title="Riporta in posta"
            onClick={() => {
              change({ id: row.id, action: 'unsnooze' })
            }}
          >
            <AlarmClockOff />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          disabled={pending}
          title="Rimuovi dalla posta"
          aria-label="Rimuovi dalla posta"
          onClick={() => {
            change({ id: row.id, action: 'remove' })
          }}
        >
          <Archive />
        </button>
      </div>
    </article>
  )
}
