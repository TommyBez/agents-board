'use client'

import { catchError } from 'next/error'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Fragment, Suspense, use, useLayoutEffect, useOptimistic, useRef, useTransition } from 'react'
import { useShortcut } from '@ui-sdk/react/shortcuts'
import { toast } from '@ui-sdk/react/toast'
import { ArrowDown, Bell, BellOff, BellRing, BookmarkPlus, Bot, Copy, Ellipsis, ExternalLink, Search } from 'lucide-react'
import { attempt } from '@/components/ui/action-form'
import { MAX_THREAD_REPLIES } from '@/lib/board/limits'
import { channelPath, pagedPath, threadIn, threadPath, type ThreadJump } from '@/lib/channels/routes'
import { inspectTaskBrief } from '@/lib/mcp/briefs'
import type { Directory, NamedActor, ThreadData } from '@/lib/types'
import { updateInbox } from '@/lib/inbox/actions'
import type { TasksPage } from '@/lib/tasks/queries'
import { ReplyComposer } from './composer'
import { DayBreak } from './dates'
import { plural } from './format'
import { revealMessage, ThreadMessage, useSaveToInbox } from './message-item'
import { CloseLink } from './panel-header'
import { TaskDetails } from './task-details'
import { ThreadFind, useThreadFind } from './thread-find'
import { TypingStatus, useTyping } from './typing'
import { copyLink, copyWithNotice, Options } from './ui'
import { useStickToBottom } from './use-stick-to-bottom'

interface ThreadPanelProps {
  base: string
  id: string
  data: ThreadData
  jump: ThreadJump
  following: Promise<boolean | null>
  channelFollowed: Promise<boolean>
  directory: Promise<Directory>
  tasks: Promise<TasksPage>
  viewer: NamedActor
  scheduledFiles: boolean
}

export function ThreadPanel(props: ThreadPanelProps) {
  const { base, id, data, jump, following, channelFollowed, directory, tasks, viewer, scheduledFiles } = props
  const router = useRouter()
  const closeHref = pagedPath(base, jump.pages)
  const close = () => router.replace(closeHref, { scroll: false })
  const { root } = data
  const panel = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const focused = useRef(false)
  useLayoutEffect(() => {
    if (!focused.current) {
      focused.current = true
      heading.current?.focus({ preventScroll: true })
    }
    const node = panel.current
    return () => {
      if (node?.contains(document.activeElement)) requestAnimationFrame(() => returnFocus(id))
    }
  }, [id])
  const stick = useStickToBottom(false)
  const composer = useRef<HTMLTextAreaElement>(null)
  const positioned = useRef(false)
  const find = useThreadFind(data, jump.find)
  const target = find.query !== null ? find.target : (jump.unread ?? id)
  const typing = useTyping(root.channel)
  const search = (query: string | null) => {
    find.update(query)
    if (query !== null && data.earlier) router.replace(threadIn(base, id, { ...jump, all: true }), { scroll: false })
  }
  useShortcut('escape', find.query !== null ? () => find.update(null) : close, { description: 'Chiudi conversazione', allowInInput: false })
  useLayoutEffect(() => {
    const el = stick.ref.current
    if (!el) return
    if (!positioned.current) {
      positioned.current = true
      if (target && target !== root.id) revealMessage(el, target)
    } else if (find.query === null) stick.settle()
  }, [stick, data, target, root.id, find.query])
  useLayoutEffect(() => {
    if (find.target && stick.ref.current) revealMessage(stick.ref.current, find.target)
  }, [stick, find.target, find.term])
  return (
    <div ref={panel} className="contents">
      <div className="panel-header gap-2 sm:px-4">
        <h2 ref={heading} tabIndex={-1} className="min-w-0 flex-1 rounded-md text-[16px] font-semibold tracking-tight">
          {data.task ? 'Task' : 'Conversazione'}
          <Link
            href={channelPath(root.channel)}
            className="mt-0.5 flex max-w-full items-center gap-1 text-[12px] leading-4 font-medium text-muted-foreground hover:text-primary"
          >
            <span className="truncate">#{root.channel}</span>
            <ExternalLink className="size-3 shrink-0" />
          </Link>
        </h2>
        <ThreadMenuBoundary id={id} data={data} viewer={viewer.handle} onFind={() => search('')}>
          <Suspense fallback={<ThreadMenu id={id} data={data} viewer={viewer.handle} onFind={() => search('')} />}>
            <FollowedThreadMenu
              id={id}
              data={data}
              viewer={viewer.handle}
              onFind={() => search('')}
              following={following}
              channelFollowed={channelFollowed}
            />
          </Suspense>
        </ThreadMenuBoundary>
        <CloseLink href={closeHref} />
      </div>
      <ThreadFind find={find} more={data.earlier} />
      <div className="scroll-pane py-2" ref={stick.ref} onScroll={stick.onScroll}>
        <ThreadMessage message={root} highlight={find.target === root.id} match={find.term} directory={directory} />
        {data.source && (
          <div className="mx-5 my-2 rounded-lg bg-sidebar p-3 text-sm">
            <p className="mb-1 text-muted-foreground">Discussione interna. Nessun contenuto viene copiato.</p>
            <Link href={data.source.href} className="font-semibold text-primary hover:underline">
              Prepara risposta per {data.source.name} →
            </Link>
          </div>
        )}
        {data.task && (
          <TaskDetails
            task={data.task}
            base={base}
            dependencies={data.dependencies}
            directory={directory}
            tasks={tasks}
            viewer={viewer.handle}
            onAnswer={() => composer.current?.focus()}
          />
        )}
        <div className="mx-5 mt-1 flex items-center gap-3 py-2">
          <h3 className="shrink-0 text-[12px] font-medium text-muted-foreground">
            {data.earlier
              ? `${data.replies.length}+ risposte`
              : data.replies.length
                ? plural(data.replies.length, 'risposta', 'risposte')
                : 'Nessuna risposta'}
          </h3>
          <span className="h-px flex-1 bg-border" />
          {data.replies.length > 0 && (
            <button
              className="filter-btn"
              type="button"
              onClick={() => {
                find.update(null)
                stick.follow()
              }}
            >
              <ArrowDown />
              Ultima risposta
            </button>
          )}
        </div>
        {data.earlier && (
          <Link
            href={threadIn(base, id, { ...jump, all: true })}
            replace
            scroll={false}
            className="button small mx-auto my-2 flex w-fit"
          >
            Mostra le risposte precedenti
          </Link>
        )}
        {data.replies.map((reply, index) => (
          <Fragment key={reply.id}>
            <DayBreak at={reply.createdAt} previous={(data.replies[index - 1] ?? root).createdAt} />
            {jump.unread === reply.id && !find.term && (
              <div className="mx-5 flex items-center gap-2 text-[12px] font-medium text-primary">
                <span className="h-px flex-1 bg-primary/30" />
                Da leggere
                <span className="h-px flex-1 bg-primary/30" />
              </div>
            )}
            <ThreadMessage message={reply} highlight={target === reply.id} match={find.term} directory={directory} />
          </Fragment>
        ))}
        {data.truncated && (
          <div className="mx-5 my-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[13px]">
            <span className="subtle">Mostrate le prime {MAX_THREAD_REPLIES.toLocaleString('it')} risposte</span>
            <Link
              href={threadIn(base, root.id, { pages: jump.pages })}
              replace
              scroll={false}
              className="font-medium text-primary hover:underline"
            >
              Vai alle ultime risposte
            </Link>
          </div>
        )}
      </div>
      <div className="shrink-0 px-5">
        <TypingStatus items={typing} thread={root.id} />
      </div>
      <ReplyComposer
        key={root.id}
        channel={root.channel}
        thread={root.id}
        field={composer}
        viewer={viewer}
        directory={directory}
        scheduledFiles={scheduledFiles}
        onPosted={() => stick.follow()}
      />
    </div>
  )
}

function returnFocus(id: string) {
  const active = document.activeElement
  if (active instanceof HTMLElement && active !== document.body && active.checkVisibility()) return
  const links = document.querySelectorAll<HTMLElement>(`[data-thread-link="${CSS.escape(id)}"]`)
  Array.from(links)
    .find((link) => link.checkVisibility())
    ?.focus()
}

interface FollowedThreadMenuProps extends Omit<ThreadMenuProps, 'following' | 'muted'> {
  following: Promise<boolean | null>
  channelFollowed: Promise<boolean>
}

const ThreadMenuBoundary = catchError((props: ThreadMenuProps) => <ThreadMenu {...props} />)

function FollowedThreadMenu({ following, channelFollowed, ...props }: FollowedThreadMenuProps) {
  return <ThreadMenu {...props} following={use(following)} muted={use(channelFollowed)} />
}

interface ThreadMenuProps {
  id: string
  data: ThreadData
  viewer: string
  onFind: () => void
  following?: boolean | null
  muted?: boolean
}

function ThreadMenu({ id, data, viewer, onFind, following: resolved, muted }: ThreadMenuProps) {
  const { root, task } = data
  const saving = useSaveToInbox()
  const [changing, start] = useTransition()
  const pending = saving.pending || changing
  const [following, show] = useOptimistic(resolved)
  const followLabel = following ? 'Smetti di seguire la conversazione' : 'Segui conversazione'
  const change = (action: 'follow' | 'unfollow', notice?: string) =>
    start(async () => {
      show(action === 'follow')
      const result = await attempt(() => updateInbox({ id: root.id, action }))
      if (!result.ok) toast(result.error)
      else if (notice) toast(notice)
    })
  const copyBrief = () => {
    if (!task) return
    const assignee = task.assignee
    const mine = assignee?.kind === 'external-agent' && assignee.via === viewer
    void copyWithNotice(inspectTaskBrief(task.id, mine ? assignee.name : undefined), 'Contesto copiato', 'Copia non riuscita.')
  }
  return (
    <>
      {typeof following === 'boolean' && (
        <button
          type="button"
          className="icon-btn"
          aria-pressed={following}
          title={followLabel}
          aria-label={followLabel}
          disabled={pending}
          onClick={() => change(following ? 'unfollow' : 'follow')}
        >
          {following ? <BellRing /> : <Bell />}
        </button>
      )}
      <button
        type="button"
        className="icon-btn"
        title="Copia link"
        aria-label="Copia link"
        onClick={() => void copyLink(threadPath(root.channel, id))}
      >
        <Copy />
      </button>
      <Options
        disabled={pending}
        title="Opzioni conversazione"
        items={[
          { title: 'Cerca nella conversazione', icon: Search, run: onFind },
          !!task && { title: 'Copia contesto per agente', icon: Bot, run: copyBrief },
          { title: 'Salva in posta', icon: BookmarkPlus, run: () => saving.save(root.id) },
          following === false &&
            muted && {
              title: 'Silenzia conversazione',
              icon: BellOff,
              run: () => change('unfollow', 'Conversazione silenziata'),
            },
        ]}
      >
        <Ellipsis />
      </Options>
    </>
  )
}
