'use client'

import { useShortcut } from '@ui-sdk/react/shortcuts'
import { ArrowDown, Bell, BellOff, BellRing, BookmarkPlus, Bot, Copy, ExternalLink, Search } from 'lucide-react'
import { catchError } from 'next/error'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Fragment, startTransition, Suspense, use, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react'

import { Button } from '@/components/ui/button'
import { MAX_THREAD_REPLIES } from '@/lib/board/limits'
import { channelPath, pagedPath, threadIn, threadPath } from '@/lib/channels/routes'
import type { ThreadJump } from '@/lib/channels/routes'
import { updateInbox } from '@/lib/inbox/actions'
import { inspectTaskBrief } from '@/lib/mcp/briefs'
import type { ThreadData } from '@/lib/messages/queries'
import type { TasksPage } from '@/lib/tasks/page'

import { useFollowing } from './channel-actions'
import { ReplyComposer } from './composer'
import { DayBreak } from './dates'
import { plural } from './format'
import { MessageRow, useSaveToInbox } from './message-item'
import { TaskDetails } from './task-details'
import { ThreadFind, useThreadFind } from './thread-find'
import { CloseLink, keptUnread, useView } from './thread-link'
import { TypingStatus, useTyping } from './typing'
import { copyLink, copyWithNotice, Options } from './ui'
import { useStickToBottom } from './use-stick-to-bottom'
import { useViewer } from './workspace-data'

interface ThreadPanelProps {
  id: string
  data: ThreadData
  jump: ThreadJump
  following: Promise<boolean | null>
  channelFollowed: Promise<boolean>
  tasks: Promise<TasksPage>
}

const repliesLabel = ({ earlier, replies }: ThreadData) => {
  if (earlier) {
    return `${replies.length}+ risposte`
  }
  return replies.length ? plural(replies.length, 'risposta', 'risposte') : 'Nessuna risposta'
}

export const ThreadPanel = ({ id, data, jump, following, channelFollowed, tasks }: ThreadPanelProps) => {
  const router = useRouter()
  const view = useView()
  const close = () => {
    router.replace(pagedPath(view, jump.pages), { scroll: false })
  }
  const { root } = data
  const watchFocus = useCallback(
    (node: HTMLDivElement) => () => {
      if (node.contains(document.activeElement)) {
        requestAnimationFrame(() => {
          returnFocus(id)
        })
      }
    },
    [id]
  )
  const stick = useStickToBottom(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const shown = useRef<ThreadData | null>(null)
  const find = useThreadFind(data, jump.find)
  const target = find.query === null ? (jump.unread ?? id) : find.found?.id
  const typing = useTyping(root.channel)
  const wholeThread = threadIn(view, id, { ...jump, all: true })
  const menu = {
    id,
    data,
    onFind: () => {
      find.update('')
      if (data.earlier) {
        router.replace(wholeThread, { scroll: false })
      }
    },
  }
  useShortcut('escape', find.query === null ? close : find.handleClose, { description: 'Chiudi conversazione', allowInInput: false })
  useLayoutEffect(() => {
    if (shown.current === null) {
      heading.current?.focus({ preventScroll: true })
      if (target !== undefined && target !== root.id) {
        stick.reveal(target)
      }
    } else if (find.query === null) {
      stick.settle()
    }
    shown.current = data
  }, [stick, data, target, root.id, find.query])
  useLayoutEffect(() => {
    if (find.found) {
      stick.reveal(find.found.id)
    }
  }, [stick, find.found])
  return (
    <div ref={watchFocus} className="contents">
      <div className="panel-header gap-2 sm:px-4">
        <h2 ref={heading} tabIndex={-1} className="min-w-0 flex-1 rounded-md text-[16px] font-semibold tracking-tight">
          {data.task ? 'Task' : 'Conversazione'}
          <Link
            href={channelPath(root.channel)}
            className="text-muted-foreground hover:text-primary mt-0.5 flex max-w-full items-center gap-1 text-[12px] leading-4 font-medium"
          >
            <span className="truncate">#{root.channel}</span>
            <ExternalLink className="size-3 shrink-0" />
          </Link>
        </h2>
        <ThreadMenuBoundary {...menu}>
          <Suspense fallback={<ThreadMenu {...menu} />}>
            <ThreadMenu {...menu} following={following} channelFollowed={channelFollowed} />
          </Suspense>
        </ThreadMenuBoundary>
        <CloseLink pages={jump.pages} />
      </div>
      <ThreadFind find={find} more={data.earlier} />
      <div className="scroll-pane py-2" ref={stick.ref} onScroll={stick.handleScroll}>
        <MessageRow message={root} place="thread" highlight={find.found?.id === root.id} match={find.term} />
        {data.source && (
          <div className="bg-sidebar mx-5 my-2 rounded-lg p-3 text-sm">
            <p className="text-muted-foreground mb-1">Discussione interna. Nessun contenuto viene copiato.</p>
            <Link href={data.source.href} className="text-primary font-semibold hover:underline">
              Prepara risposta per {data.source.name} →
            </Link>
          </div>
        )}
        {data.task && (
          <TaskDetails task={data.task} dependencies={data.dependencies} tasks={tasks} onAnswer={() => composer.current?.focus()} />
        )}
        <div className="mx-5 mt-1 flex items-center gap-3 py-2">
          <h3 className="text-muted-foreground shrink-0 text-[12px] font-medium">{repliesLabel(data)}</h3>
          <span className="bg-border h-px flex-1" />
          {data.replies.length > 0 && (
            <button
              className="filter-btn"
              type="button"
              onClick={() => {
                find.handleClose()
                stick.handleFollow()
              }}
            >
              <ArrowDown />
              Ultima risposta
            </button>
          )}
        </div>
        {data.earlier && (
          <Link href={wholeThread} replace scroll={false} className="button small mx-auto my-2 flex w-fit">
            Mostra le risposte precedenti
          </Link>
        )}
        {data.replies.map((reply, index) => (
          <Fragment key={reply.id}>
            <DayBreak at={reply.createdAt} previous={(data.replies[index - 1] ?? root).createdAt} />
            {jump.unread === reply.id && !find.term && (
              <div className="text-primary mx-5 flex items-center gap-2 text-[12px] font-medium">
                <span className="bg-primary/30 h-px flex-1" />
                Da leggere
                <span className="bg-primary/30 h-px flex-1" />
              </div>
            )}
            <MessageRow message={reply} place="thread" highlight={target === reply.id} match={find.term} />
          </Fragment>
        ))}
        {data.truncated && (
          <div className="mx-5 my-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[13px]">
            <span className="subtle">Mostrate le prime {MAX_THREAD_REPLIES.toLocaleString('it')} risposte</span>
            <Link
              href={threadIn(view, root.id, { pages: jump.pages })}
              replace
              scroll={false}
              className="text-primary font-medium hover:underline"
            >
              Vai alle ultime risposte
            </Link>
          </div>
        )}
      </div>
      <div className="shrink-0 px-5">
        <TypingStatus items={typing} thread={root.id} />
      </div>
      <ReplyComposer key={root.id} channel={root.channel} thread={root.id} field={composer} onPosted={stick.handleFollow} />
    </div>
  )
}

const returnFocus = (id: string) => {
  const active = document.activeElement
  if (active instanceof HTMLElement && active !== document.body && active.checkVisibility()) {
    return
  }
  const links = document.querySelectorAll<HTMLElement>(`[data-thread-link="${CSS.escape(id)}"]`)
  ;[...links].find((link) => link.checkVisibility())?.focus()
}

interface ThreadMenuProps extends Partial<Pick<ThreadPanelProps, 'following' | 'channelFollowed'>> {
  id: string
  data: ThreadData
  onFind: () => void
}

const ThreadMenu = ({ id, data, onFind, following: followed, channelFollowed }: ThreadMenuProps) => {
  const { root, task } = data
  const viewer = useViewer()
  const saving = useSaveToInbox(root.id)
  const { pending: changing, following, change } = useFollowing(followed && use(followed), { id: root.id })
  const inFollowedChannel = channelFollowed && use(channelFollowed)
  const pending = saving.pending || changing
  return (
    <>
      {typeof following === 'boolean' && (
        <Button
          icon={following ? BellRing : Bell}
          aria-pressed={following}
          title={following ? 'Smetti di seguire la conversazione' : 'Segui conversazione'}
          disabled={pending}
          onClick={change(following ? 'unfollow' : 'follow')}
        />
      )}
      <Button icon={Copy} title="Copia link" onClick={copyLink(threadPath(root.channel, id))} />
      <Options
        disabled={pending}
        title="Opzioni conversazione"
        items={[
          { title: 'Cerca nella conversazione', icon: Search, handleSelect: onFind },
          task !== null && {
            title: 'Copia contesto per agente',
            icon: Bot,
            handleSelect: () => {
              const { assignee } = task
              const mine = assignee?.kind === 'external-agent' && assignee.via === viewer.handle
              void copyWithNotice(inspectTaskBrief(task.id, mine ? assignee.name : undefined), 'Contesto copiato', 'Copia non riuscita.')
            },
          },
          { title: 'Salva in posta', icon: BookmarkPlus, handleSelect: saving.handleSave },
          following === false &&
            inFollowedChannel === true && {
              title: 'Silenzia conversazione',
              icon: BellOff,
              handleSelect: change('unfollow', 'Conversazione silenziata'),
            },
        ]}
      />
    </>
  )
}

const ThreadMenuBoundary = catchError((props: ThreadMenuProps) => <ThreadMenu {...props} />)

export const MarkRead = ({ id, unread }: { id: string; unread: Promise<boolean> }) => {
  const handled = useRef<Promise<boolean> | null>(null)
  const markOnOpen = useEffectEvent(async () => {
    if (handled.current !== unread) {
      handled.current = unread
      if ((await unread) && !keptUnread.has(id)) {
        startTransition(() => {
          updateInbox({ action: 'read', id }).catch(() => null)
        })
      }
    }
  })
  useEffect(() => {
    markOnOpen().catch(() => null)
  }, [])
  return null
}
