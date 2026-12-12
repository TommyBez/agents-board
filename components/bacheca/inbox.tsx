'use client'

import Link from 'next/link'
import { useState } from 'react'
import { toast } from '@ui-sdk/react/toast'
import useSWR from 'swr'
import {
  AlarmClock,
  AlarmClockOff,
  Archive,
  CalendarClock,
  CalendarDays,
  CheckCheck,
  Clock,
  Inbox as InboxIcon,
  Mail,
  MailOpen,
  Paperclip,
  Search,
  Trash2,
} from 'lucide-react'
import { channelPath } from '@/lib/channels/policy'
import { updateInbox } from '@/lib/inbox/actions'
import { isUnread, type InboxChange, type InboxRow, type InboxView } from '@/lib/inbox/model'
import { cancelScheduledMessage } from '@/lib/messages/actions'
import { cn } from '@/lib/utils'
import { AuthorAvatar, useActor } from './author'
import { fullDate, shortDate, snippet, tomorrow } from './format'
import { useWorkspace } from './navigation'
import { Empty, ErrorNote, Loading, MenuButton, Modal, More, Options, useAction } from './ui'
import { useInbox, useWorkspaceUpdates } from './workspace-data'

const views = [
  { key: 'all', title: 'Tutti' },
  { key: 'unread', title: 'Da leggere' },
  { key: 'snoozed', title: 'Posticipati' },
] as const
const reasons: Record<string, string> = {
  mention: 'Menzione',
  added: 'Salvato',
  thread: 'Risposta',
  task: 'Task',
  channel: 'Canale seguito',
}

export function Inbox() {
  const { search } = useWorkspace()
  const [view, setView] = useState<InboxView>('all')
  const list = useInbox(view)
  return (
    <>
      <header className="panel-header">
        <MenuButton />
        <InboxIcon className="size-5 text-muted-foreground" />
        <h1 className="panel-title">In arrivo</h1>
        <button type="button" className="icon-btn ml-auto" onClick={() => search()} aria-label="Cerca">
          <Search />
        </button>
      </header>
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
            <Loading />
          ) : (
            <>
              {list.items.length > 0 ? (
                <div className="divide-y border-y">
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
  const { openThread, thread } = useWorkspace()
  const refresh = useWorkspaceUpdates()
  const { pending, run, error } = useAction()
  const author = row.last.author
  const actor = useActor(author.handle)
  const unread = isUnread(row)
  const kind =
    row.unreadTask === 'ready'
      ? 'Pronto per te'
      : row.unreadTask === 'assigned'
        ? 'Assegnato a te'
        : ['mention', 'added', 'task', 'thread', 'channel'].filter((key) => row.reasons.includes(key)).map((key) => reasons[key])[0]
  const change = (input: InboxChange) =>
    run(
      () => updateInbox(input),
      () => {
        void refresh.inbox()
        if (input.action === 'remove' || input.action === 'snooze') {
          const removed = input.action === 'remove'
          toast(removed ? 'Rimosso dalla posta' : 'Conversazione posticipata', {
            action: {
              label: removed ? 'Riaggiungi' : 'Annulla',
              onAction: async () => {
                const outcome = await updateInbox({ id: row.id, action: removed ? 'add' : 'unsnooze' })
                if (!outcome.ok) toast(outcome.error)
                await refresh.inbox()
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
        'group relative flex flex-wrap items-center gap-x-3 px-1 py-4 sm:px-3',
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
          <AuthorAvatar {...author} />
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
            {actor?.name ?? author.name}
            {author.via && ` via @${author.via}`}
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

interface Schedule {
  id: string
  channel: string
  thread: string | null
  text: string
  next: string
  every: number | null
  files: number
}

export function Scheduled() {
  const { data, error, mutate } = useSWR<Schedule[] | null>('/api/schedules')
  const { openThread } = useWorkspace()
  const [removing, setRemoving] = useState<Schedule | null>(null)
  const action = useAction()
  return (
    <>
      <header className="panel-header">
        <MenuButton />
        <CalendarClock className="size-5 text-muted-foreground" />
        <h1 className="panel-title">Programmati</h1>
      </header>
      <div className="scroll-pane">
        <div className="mx-auto max-w-[930px] px-4 py-5 sm:px-7">
          {data === null || error ? (
            <ErrorNote error="Non riesco a caricare gli invii." retry={() => void mutate()} />
          ) : !data ? (
            <Loading />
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
                      {schedule.every && (
                        <span className="subtle">
                          {schedule.every === 86400000 ? 'Ogni giorno' : schedule.every === 604800000 ? 'Ogni settimana' : 'Ricorrente'}
                        </span>
                      )}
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
                    onClick={() => {
                      action.clear()
                      setRemoving(schedule)
                    }}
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
        <Modal title="Annullare l’invio?" onClose={() => setRemoving(null)} busy={action.pending}>
          <div className="space-y-4 p-5 text-sm">
            <p>
              Il messaggio previsto per il {fullDate(removing.next)} in #{removing.channel} verrà eliminato
              {removing.every ? ' insieme a tutte le ripetizioni future' : ''}.
            </p>
            <ErrorNote error={action.error} />
            <div className="flex justify-end gap-2">
              <button type="button" className="button" disabled={action.pending} onClick={() => setRemoving(null)}>
                Indietro
              </button>
              <button
                type="button"
                className="button danger"
                disabled={action.pending}
                onClick={() =>
                  action.run(
                    () => cancelScheduledMessage(removing.id),
                    () => {
                      setRemoving(null)
                      toast('Invio annullato')
                      void mutate()
                    },
                  )
                }
              >
                Annulla invio
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
