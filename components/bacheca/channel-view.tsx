'use client'

import { Fragment, use, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from '@ui-sdk/react/toast'
import useSWR from 'swr'
import {
  ArrowDown,
  ArrowRight,
  Bell,
  BellRing,
  ChevronRight,
  CircleCheckBig,
  Hash,
  ListChecks,
  LockKeyhole,
  MessageSquare,
  Plus,
  Search,
  Users,
} from 'lucide-react'
import { updateInbox } from '@/lib/inbox/actions'
import { compareTasks } from '@/lib/tasks/overview'
import { isFinished } from '@/lib/tasks/policy'
import type { ChatTask } from '@/lib/types'
import { cn } from '@/lib/utils'
import { ArchiveChannelButton } from './archive-channel-button'
import { AuthorAvatar } from './author'
import { ChannelMembers } from './channel-members'
import { Composer } from './composer'
import { dateKey, dayLabel, snippet } from './format'
import { useTyping } from './typing'
import { MessageItem } from './message-item'
import { useWorkspace } from './navigation'
import { TaskBoard } from './task-board'
import { TaskMeta, TaskPerson } from './task-card'
import { TaskStateBadge } from './task-state-badge'
import { Empty, ErrorNote, Loading, MenuButton, More, useAction } from './ui'
import { useMembers, usePeople, useStream, useTasks, useWorkspaceUpdates, WorkspaceDirectory } from './workspace-data'

export function ChannelView() {
  const { viewer, channel, thread, isAdmin, vista, go, search, create, directory: showDirectory } = useWorkspace()
  const directory = use(WorkspaceDirectory)
  const { data: members, error, mutate } = useMembers(channel)
  const list = useTasks(channel)
  const { data: follows } = useSWR<string[] | null>('/api/follows')
  const following = follows?.includes(channel)
  const action = useAction()
  const refresh = useWorkspaceUpdates()
  const active = list.items.filter((task) => !isFinished(task.state)).sort(compareTasks)
  const restricted = members?.isPrivate ?? directory?.channels.find((item) => item.path === channel)?.isPrivate
  if (members === null || list.denied)
    return (
      <div className="p-4">
        <MenuButton />
        <ErrorNote error="Il canale non è più disponibile." />
      </div>
    )
  const toggle = () =>
    action.run(
      () => updateInbox({ action: following ? 'unfollow' : 'follow', channel }),
      () => {
        void refresh.inbox()
        toast(following ? 'Hai smesso di seguire il canale' : `Ora segui #${channel}`)
      },
    )
  return (
    <>
      <header className="@container shrink-0 border-b">
        <div className="panel-header border-none">
          <MenuButton />
          <h1 className="panel-title flex min-w-0 items-center gap-1.5">
            {restricted ? (
              <LockKeyhole className="size-[18px] shrink-0 text-muted-foreground" aria-label="Privato" />
            ) : (
              <Hash className="size-5 shrink-0 text-muted-foreground" />
            )}
            <span className="truncate">{channel}</span>
          </h1>
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            {members?.isPrivate && <ChannelMembers channel={channel} viewer={viewer} data={members} />}
            <button type="button" className="icon-btn" title="Cerca nel canale" aria-label="Cerca nel canale" onClick={() => search(true)}>
              <Search />
            </button>
            {follows && (
              <button
                type="button"
                className="icon-btn"
                title={following ? 'Non seguire più il canale' : 'Segui il canale in posta'}
                aria-label={following ? 'Non seguire più il canale' : 'Segui il canale in posta'}
                aria-pressed={following}
                onClick={toggle}
                disabled={action.pending}
              >
                {following ? <BellRing /> : <Bell />}
              </button>
            )}
            {isAdmin && <ArchiveChannelButton channel={channel} />}
            <button
              className="button primary ml-1.5 px-2.5 @md:ml-3 @md:px-3"
              type="button"
              onClick={() => create({ channel })}
              aria-label="Nuovo task"
              title="Nuovo task"
            >
              <Plus />
              <span className="hidden @md:inline">Nuovo task</span>
            </button>
          </div>
        </div>
        <div className="flex items-center gap-6 px-4 sm:px-6">
          <button type="button" className="tab" onClick={() => go('messaggi')} aria-current={vista === 'messaggi' ? 'page' : undefined}>
            <MessageSquare />
            Messaggi
          </button>
          <button type="button" className="tab" onClick={() => go('task')} aria-current={vista === 'task' ? 'page' : undefined}>
            <ListChecks />
            Task
            {active.length > 0 && (
              <span className="rounded-md bg-secondary px-1.5 text-xs leading-5 font-medium text-secondary-foreground tabular-nums">
                {active.length}
                {list.more && '+'}
              </span>
            )}
          </button>
          <button
            type="button"
            aria-label="Persone e agenti nel canale"
            title="Persone e agenti nel canale"
            aria-haspopup="dialog"
            className={cn('icon-btn ml-auto', !thread && vista === 'messaggi' && 'xl:hidden')}
            onClick={() => showDirectory('channel')}
          >
            <Users />
          </button>
        </div>
      </header>
      {error && <ErrorNote error="Non riesco ad aggiornare i membri." retry={() => void mutate()} />}
      <ErrorNote error={action.error} />
      {vista === 'task' ? (
        <TaskBoard />
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1">
          <ChannelMessages key={channel} />
          {!thread && <ChannelSummary tasks={list.items} open={active} more={list.more} loading={list.loading} failed={list.failed} />}
        </div>
      )}
    </>
  )
}

function ChannelMessages() {
  const { channel, today } = useWorkspace()
  const list = useStream(channel)
  const typing = useTyping(channel)
  const threads = useMemo(() => {
    const unique = new Map(list.items.map((row) => [row.root.id, row]))
    return Array.from(unique.values()).sort((a, b) => a.root.createdAt.localeCompare(b.root.createdAt))
  }, [list.items])
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const anchor = useRef<{ top: number; height: number } | null>(null)
  const [unseen, setUnseen] = useState(false)
  const latest = threads.at(-1)?.root.id
  function bottom() {
    stick.current = true
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
    setUnseen(false)
  }
  useLayoutEffect(() => {
    if (!latest || anchor.current) return
    if (stick.current) bottom()
    else setUnseen(true)
  }, [latest])
  useLayoutEffect(() => {
    if (stick.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
  }, [typing, today])
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || !anchor.current || list.loadingMore) return
    el.scrollTop = anchor.current.top + (el.scrollHeight - anchor.current.height)
    anchor.current = null
  }, [list.loadingMore, threads])
  if (list.denied) return <ErrorNote error="Non hai più accesso a questo canale." />
  return (
    <div className="relative flex min-w-0 flex-1 flex-col">
      <div
        className="scroll-pane [overflow-anchor:none]"
        ref={scroller}
        aria-label={`Messaggi in #${channel}`}
        onScroll={(event) => {
          const el = event.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 72
          if (stick.current && unseen) setUnseen(false)
        }}
      >
        {list.loading ? (
          <Loading />
        ) : (
          <div className={cn('flex min-h-full flex-col py-3', !threads.length && 'justify-center')}>
            <More
              label="Carica messaggi precedenti"
              list={{
                ...list,
                next: () => {
                  const el = scroller.current
                  if (el) anchor.current = { height: el.scrollHeight, top: el.scrollTop }
                  list.next()
                },
              }}
            />
            {!list.failed && threads.length === 0 && <Empty icon={Hash} title={`Nessun messaggio in #${channel}`} />}
            {threads.map((row, index) => {
              const at = row.root.createdAt
              const newDay = !index || dateKey(at, !!today) !== dateKey(threads[index - 1].root.createdAt, !!today)
              return (
                <Fragment key={row.root.id}>
                  {newDay && <DateLine at={at} />}
                  <MessageItem message={row.root} summary={row} typing={typing} />
                </Fragment>
              )
            })}
          </div>
        )}
      </div>
      {unseen && (
        <div className="relative flex justify-center">
          <button type="button" className="button primary small absolute bottom-2 z-10 rounded-full shadow-md" onClick={bottom}>
            <ArrowDown />
            Nuovi messaggi
          </button>
        </div>
      )}
      <Composer channel={channel} onPosted={bottom} />
    </div>
  )
}

export function DateLine({ at }: { at: string }) {
  const { today } = useWorkspace()
  return (
    <div className="flex items-center gap-3 px-5 py-3 sm:px-6">
      <span className="h-px flex-1 bg-border" />
      <time className="text-[12px] font-medium text-muted-foreground" dateTime={at}>
        {dayLabel(at, !!today)}
      </time>
      <span className="h-px flex-1 bg-border" />
    </div>
  )
}

function ChannelSummary({
  open,
  tasks,
  more,
  loading,
  failed,
}: {
  open: ChatTask[]
  tasks: ChatTask[]
  more: boolean
  loading: boolean
  failed: boolean
}) {
  const { channel, go, openThread, create, directory } = useWorkspace()
  const { data } = usePeople(channel)
  const { people = [], agents = [] } = data ?? {}
  const count = people.length + agents.length
  const bots = agents.slice(0, 18 - Math.min(9, people.length))
  const members = [...bots, ...people.slice(0, 18 - bots.length)]
  const completed = tasks.filter((item) => item.state === 'completed').length
  const total = tasks.filter((item) => item.state !== 'canceled').length
  const issues = tasks.filter((item) => item.state === 'failed' || item.state === 'blocked')
  return (
    <aside
      aria-label="Riepilogo del canale"
      className="hidden w-[290px] shrink-0 flex-col gap-6 overflow-y-auto border-l bg-[#fbfcfe] px-5 py-6 xl:flex 2xl:w-[314px]"
    >
      <section>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold tracking-tight">Lavoro nel canale</h2>
          <button type="button" className="icon-btn size-7" aria-label="Crea task nel canale" onClick={() => create({ channel })}>
            <Plus />
          </button>
        </div>
        {failed ? (
          <p className="subtle">Non riesco ad aggiornare i task.</p>
        ) : loading ? (
          <Loading />
        ) : total ? (
          <>
            <div className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <CircleCheckBig size={14} />
                {completed} di {total} completati
              </span>
              <span className="font-semibold text-foreground">{Math.round((completed / total) * 100)}%</span>
            </div>
            <div className="mt-2 mb-5 flex h-1.5 overflow-hidden rounded-full bg-[#e7eaf3]">
              <span className="bg-[#20ae82]" style={{ width: (completed / total) * 100 + '%' }} />
              <span className="bg-[#f7b157]" style={{ width: (issues.length / total) * 100 + '%' }} />
            </div>
            {more && <p className="subtle mb-3">Primi {tasks.length} task</p>}
            <div className="space-y-2.5">
              {[...new Set([...issues, ...open])].slice(0, 4).map((task) => (
                <button
                  type="button"
                  className="flex w-full min-w-0 flex-col gap-2 rounded-xl border bg-white p-3 text-left shadow-[0_1px_2px_#30375208] hover:border-primary/35"
                  key={task.id}
                  onClick={() => openThread(task.id)}
                >
                  <span className="flex w-full items-center justify-between gap-2">
                    <TaskStateBadge state={task.state} />
                    <ChevronRight size={14} className="text-muted-foreground" />
                  </span>
                  <span className="line-clamp-2 text-[14px] leading-5 font-medium wrap-anywhere">{snippet(task.text)}</span>
                  <TaskPerson task={task} />
                  <TaskMeta task={task} className="empty:hidden" />
                </button>
              ))}
            </div>
            <button
              type="button"
              className="mt-4 flex items-center gap-1 text-[13px] font-medium text-primary hover:underline"
              onClick={() => go('task')}
            >
              Tutti i task <ArrowRight size={14} />
            </button>
          </>
        ) : (
          <div className="rounded-xl border border-dashed border-input p-4">
            <p className="subtle">Nessun task nel canale.</p>
            <button
              type="button"
              onClick={() => create({ channel })}
              className="mt-3 flex items-center gap-1 text-sm font-medium text-primary"
            >
              <Plus size={14} />
              Crea task
            </button>
          </div>
        )}
      </section>
      {members.length > 0 && (
        <section className="space-y-3 border-t pt-5">
          <h2>
            <button
              className="flex min-h-8 w-full items-center gap-2 pr-2 text-[14px] font-semibold hover:text-primary"
              type="button"
              aria-label={`Persone e agenti nel canale ${count}`}
              aria-haspopup="dialog"
              onClick={() => directory('channel')}
            >
              <Users size={15} className="text-muted-foreground" /> Nel canale{' '}
              <span className="text-xs font-normal text-muted-foreground">{count}</span>
              <ChevronRight size={15} className="ml-auto text-muted-foreground" />
            </button>
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {members.slice(0, 18).map((member) => (
              <button
                className="rounded-full ring-primary/25 hover:ring-2"
                key={member.handle}
                type="button"
                title={`${member.name} · @${member.handle}`}
                aria-label={`Task di @${member.handle}`}
                onClick={() => go('progetti', { actor: member.handle })}
              >
                <AuthorAvatar {...member} kind={member.kind === 'person' ? 'human' : member.kind} size="sm" />
              </button>
            ))}
            {count > members.length && (
              <button
                className="rounded-md bg-secondary px-1.5 text-xs font-medium text-secondary-foreground hover:bg-accent hover:text-primary"
                type="button"
                aria-label={`+${count - members.length} · Mostra tutti i partecipanti`}
                aria-haspopup="dialog"
                onClick={() => directory('channel')}
              >
                +{count - members.length}
              </button>
            )}
          </div>
        </section>
      )}
    </aside>
  )
}
