'use client'

import { useState } from 'react'
import { toast } from '@ui-sdk/react/toast'
import {
  AlarmClock,
  AlarmClockOff,
  Archive,
  CalendarClock,
  CalendarDays,
  CheckCheck,
  Clock,
  Mail,
  MailOpen,
  Search,
} from 'lucide-react'
import { ErrorNote } from '@/components/ui/error-note'
import { useAction } from '@/components/ui/use-action'
import { isUnread, type InboxChange, type InboxRow, type InboxView } from '@/lib/inbox/model'
import { viaPerson } from '@/lib/mentions'
import { snippet } from '@/lib/messages/snippet'
import { cn } from '@/lib/utils'
import { ActorAvatar, ActorName } from './author'
import { useDates } from './dates'
import { tomorrow } from './format'
import { useMutations } from './mutations'
import { useRoute } from './navigation'
import { useOverlays } from './overlays'
import { PanelHeader } from './panel-header'
import { INBOX_ROW, ROW_LIST } from './row-layout'
import { RowsSkeleton } from './skeletons'
import { Empty, More, Options } from './ui'
import { useInbox } from './workspace-data'

const views = [
  { key: 'all', title: 'Tutti' },
  { key: 'unread', title: 'Da leggere' },
  { key: 'snoozed', title: 'Posticipati' },
] as const
const REASONS = [
  ['mention', 'Menzione'],
  ['added', 'Salvato'],
  ['task', 'Task'],
  ['thread', 'Risposta'],
  ['channel', 'Canale seguito'],
] as const

export function Inbox() {
  const { search } = useOverlays()
  const [view, setView] = useState<InboxView>('all')
  const list = useInbox(view)
  return (
    <>
      <PanelHeader view="posta">
        <button type="button" className="icon-btn ml-auto" onClick={() => search()} aria-label="Cerca">
          <Search />
        </button>
      </PanelHeader>
      <div className="scroll-pane" key={view}>
        <div className="mx-auto max-w-[980px] px-4 py-5 sm:px-7">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div className="inline-flex rounded-lg bg-muted p-1" role="group" aria-label="Filtra posta">
              {views.map(({ key, title }) => (
                <button key={key} type="button" className="filter-btn" aria-pressed={key === view} onClick={() => setView(key)}>
                  {title}
                </button>
              ))}
            </div>
          </div>
          {list.denied ? (
            <ErrorNote error="Posta non disponibile." />
          ) : list.loading ? (
            <RowsSkeleton label="Caricamento della posta…" />
          ) : (
            <>
              {list.items.length > 0 ? (
                <div className={ROW_LIST}>
                  {list.items.map((row) => (
                    <InboxItem key={row.id} row={row} />
                  ))}
                </div>
              ) : (
                !list.failed &&
                !list.more && (
                  <div className="pt-[12vh]">
                    <Empty
                      icon={view === 'snoozed' ? AlarmClock : CheckCheck}
                      title={
                        view === 'snoozed' ? 'Nessuna conversazione posticipata' : view === 'unread' ? 'Hai letto tutto' : 'Posta vuota'
                      }
                    />
                  </div>
                )
              )}
              <More list={list} label="Carica conversazioni precedenti" />
            </>
          )}
        </div>
      </div>
    </>
  )
}

function InboxItem({ row }: { row: InboxRow }) {
  const { openThread, thread } = useRoute()
  const { updateInbox } = useMutations()
  const { pending, run, error } = useAction()
  const { fullDate, shortDate } = useDates()
  const author = row.last.author
  const unread = isUnread(row)
  const kind =
    row.unreadTask === 'ready'
      ? 'Pronto per te'
      : row.unreadTask === 'assigned'
        ? 'Assegnato a te'
        : REASONS.find(([key]) => row.reasons.includes(key))?.[1]
  const change = (input: InboxChange) =>
    run(
      () => updateInbox(input),
      () => {
        if (input.action === 'remove' || input.action === 'snooze') {
          const removed = input.action === 'remove'
          toast(removed ? 'Rimosso dalla posta' : 'Conversazione posticipata', {
            action: {
              label: removed ? 'Riaggiungi' : 'Annulla',
              onAction: async () => {
                const outcome = await updateInbox({ id: row.id, action: removed ? 'add' : 'unsnooze' })
                if (!outcome.ok) toast(outcome.error)
              },
            },
          })
        }
      },
    )
  const snooze = (date: Date) => change({ action: 'snooze', id: row.id, until: date.toISOString() })
  const title = unread ? 'Segna come letto' : 'Segna come da leggere'
  return (
    <article
      className={cn(
        'group relative flex flex-wrap items-center gap-x-3',
        INBOX_ROW,
        thread === row.id ? 'bg-accent/65' : 'hover:bg-muted/70',
      )}
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 items-start gap-3 text-left"
        onClick={() => {
          openThread(row.id, row.unreadFrom && row.id === row.thread ? { unread: row.unreadFrom } : undefined)
          if (unread) change({ id: row.id, action: 'read' })
        }}
      >
        <span className="relative mt-0.5 flex">
          <ActorAvatar {...author} />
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
            <ActorName {...author} />
            {author.via && ` ${viaPerson(author.via)}`}
            {row.last.id !== row.first.id && ` · ${snippet(row.last.text)}`}
          </span>
          {row.snoozed && (
            <span className="mt-1 flex items-center gap-1 text-xs text-primary">
              <Clock size={13} />
              {fullDate(row.snoozed)}
            </span>
          )}
        </span>
      </button>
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
        {row.snoozed ? (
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
      {error && (
        <div className="mt-2 basis-full">
          <ErrorNote error={error} />
        </div>
      )}
    </article>
  )
}
