'use client'

import { useOptimistic, useTransition } from 'react'
import { toast } from '@ui-sdk/react/toast'
import { AlarmClock, AlarmClockOff, Archive, CalendarClock, CalendarDays, Clock, Mail, MailOpen } from 'lucide-react'
import { attempt } from '@/components/ui/action-form'
import { Avatar } from '@/components/ui/avatar'
import { INBOX_PATHS, threadIn } from '@/lib/channels/routes'
import { changedRow, isUnread, type InboxChange, type InboxRow as Row, type InboxView } from '@/lib/inbox/model'
import { viaPerson } from '@/lib/mentions'
import { snippet } from '@/lib/messages/snippet'
import { cn } from '@/lib/utils'
import { updateInbox } from '@/lib/inbox/actions'
import { useDates } from './dates'
import { tomorrow } from './format'
import { INBOX_ROW } from './row-layout'
import { ThreadLink } from './thread-link'
import { Options } from './ui'

const REASONS = [
  ['mention', 'Menzione'],
  ['added', 'Salvato'],
  ['task', 'Task'],
  ['thread', 'Risposta'],
  ['channel', 'Canale seguito'],
] as const

export function InboxRow({ row, view }: { row: Row; view: InboxView }) {
  const [pending, start] = useTransition()
  const { fullDate, shortDate } = useDates()
  const [shown, apply] = useOptimistic({ unread: isUnread(row), snoozed: row.snoozed, gone: false }, (state, change: InboxChange) =>
    changedRow(state, change, view),
  )
  const author = row.last.author
  const { unread, snoozed } = shown
  const kind =
    row.unreadTask === 'ready'
      ? 'Pronto per te'
      : row.unreadTask === 'assigned'
        ? 'Assegnato a te'
        : REASONS.find(([key]) => row.reasons.includes(key))?.[1]
  const change = (input: InboxChange) =>
    start(async () => {
      apply(input)
      const result = await attempt(() => updateInbox(input))
      if (!result.ok) toast(result.error)
      else if (input.action === 'remove' || input.action === 'snooze') {
        const removed = input.action === 'remove'
        toast(removed ? 'Rimosso dalla posta' : 'Conversazione posticipata', {
          action: {
            label: removed ? 'Riaggiungi' : 'Annulla',
            onAction: async () => {
              const outcome = await attempt(() => updateInbox({ id: row.id, action: removed ? 'add' : 'unsnooze' }))
              if (!outcome.ok) toast(outcome.error)
            },
          },
        })
      }
    })
  const snooze = (date: Date) => change({ action: 'snooze', id: row.id, until: date.toISOString() })
  const title = unread ? 'Segna come letto' : 'Segna come da leggere'
  if (shown.gone) return null
  return (
    <article
      className={cn(
        'group relative flex flex-wrap items-center gap-x-3 hover:bg-muted/70 has-[>a[aria-current=true]]:bg-accent/65',
        INBOX_ROW,
      )}
    >
      <ThreadLink
        id={row.id}
        href={threadIn(INBOX_PATHS[view], row.id, row.unreadFrom && row.id === row.thread ? { unread: row.unreadFrom } : undefined)}
        className="flex min-w-0 flex-1 items-start gap-3 text-left"
      >
        <span className="relative mt-0.5 flex">
          <Avatar {...author} />
          {unread && (
            <span className="absolute -top-0.5 -right-0.5 size-3 rounded-full border-2 border-white bg-primary">
              <span className="sr-only">Da leggere</span>
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            <span className="font-medium">#{row.first.channel}</span>
            {kind && (
              <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-medium', unread ? 'bg-accent text-primary' : 'bg-secondary')}>
                {kind}
              </span>
            )}
            <time className="ml-auto" dateTime={row.at} title={fullDate(row.at)}>
              {shortDate(row.at)}
            </time>
          </span>
          <span className={cn('line-clamp-2 text-[15px] wrap-anywhere', unread ? 'font-semibold' : 'font-medium')}>
            {snippet(row.first.text) || 'Messaggio rimosso'}
          </span>
          <span className="truncate text-sm text-muted-foreground">
            {author.name}
            {author.via && ` ${viaPerson(author.via)}`}
            {row.last.id !== row.first.id && ` · ${snippet(row.last.text)}`}
          </span>
          {snoozed && (
            <span className="mt-1 flex items-center gap-1 text-xs text-primary">
              <Clock size={13} />
              {fullDate(snoozed)}
            </span>
          )}
        </span>
      </ThreadLink>
      <div className="ml-auto flex basis-full justify-end gap-0.5 pt-1 sm:basis-auto sm:pl-2 sm:pt-0">
        <button
          type="button"
          className="icon-btn"
          disabled={pending}
          title={title}
          aria-label={title}
          onClick={() => change({ id: row.id, action: unread ? 'read' : 'unread' })}
        >
          {unread ? <MailOpen /> : <Mail />}
        </button>
        {snoozed ? (
          <button
            type="button"
            className="icon-btn"
            disabled={pending}
            aria-label="Riporta in posta"
            title="Riporta in posta"
            onClick={() => change({ id: row.id, action: 'unsnooze' })}
          >
            <AlarmClockOff />
          </button>
        ) : (
          <Options
            disabled={pending}
            title="Posticipa"
            items={[
              { title: 'Tra un’ora', icon: Clock, run: () => snooze(new Date(Date.now() + 3600000)) },
              { title: 'Domani alle 9', icon: CalendarDays, run: () => snooze(tomorrow()) },
              { title: 'Tra una settimana', icon: CalendarClock, run: () => snooze(new Date(Date.now() + 7 * 86400000)) },
            ]}
          >
            <AlarmClock />
          </Options>
        )}
        <button
          type="button"
          className="icon-btn"
          disabled={pending}
          title="Rimuovi dalla posta"
          aria-label="Rimuovi dalla posta"
          onClick={() => change({ id: row.id, action: 'remove' })}
        >
          <Archive />
        </button>
      </div>
    </article>
  )
}
