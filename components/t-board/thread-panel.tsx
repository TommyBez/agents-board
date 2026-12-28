'use client'

import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu'
import { useShortcut } from '@ui-sdk/react/shortcuts'
import { toast } from '@ui-sdk/react/toast'
import { ArrowDown, Bell, BellOff, BellRing, Copy, ExternalLink, Search } from 'lucide-react'
import { catchError } from 'next/error'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Fragment,
  Suspense,
  use,
  useCallback,
  useLayoutEffect,
  useOptimistic,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react'
import type { UIEvent } from 'react'

import { attempt } from '@/components/ui/action-form'
import { updateInbox } from '@/lib/inbox/actions'
import { effectiveThreadNotification, needsJumpToLatest, threadNotificationView } from '@/lib/inbox/thread-notifications'
import type { ThreadNotificationAction, ThreadNotifications, ThreadNotificationState } from '@/lib/inbox/thread-notifications'
import { channelPath, openPath, pagedPath, threadIn } from '@/lib/spaces/routes'
import type { ThreadJump } from '@/lib/spaces/routes'
import type { TasksPage } from '@/lib/tasks/queries'
import type { Directory, NamedActor, ThreadData } from '@/lib/types'
import { cn } from '@/lib/utils'

import { ReplyComposer } from './composer'
import { DayBreak } from './dates'
import { plural } from './format'
import { revealMessage, ThreadMessage } from './message-item'
import { CloseLink } from './panel-header'
import { TaskDetails } from './task-details'
import { ThreadFind, useThreadFind } from './thread-find'
import { TypingStatus, useTyping } from './typing'
import { copyLink } from './ui'
import { useSpace } from './use-space'
import { useStickToBottom } from './use-stick-to-bottom'

interface ThreadPanelProps {
  base: string
  id: string
  data: ThreadData
  jump: ThreadJump
  notifications: Promise<ThreadNotifications | null>
  directory: Promise<Directory>
  tasks: Promise<TasksPage>
  viewer: NamedActor
  readOnly: boolean
  scheduledFiles: boolean
  externalSync: Promise<boolean>
}

const repliesLabel = ({ earlier, replies }: ThreadData) => {
  if (earlier) {
    return `${replies.length}+ risposte`
  }
  return replies.length ? plural(replies.length, 'risposta', 'risposte') : 'Nessuna risposta'
}

export const ThreadPanel = (props: ThreadPanelProps) => {
  const { base, id, data, jump, notifications, directory, tasks, viewer, readOnly, scheduledFiles, externalSync } = props
  const router = useRouter()
  const space = useSpace()
  const closeHref = pagedPath(base, jump.pages)
  const close = () => {
    router.replace(closeHref, { scroll: false })
  }
  const { root } = data
  const panel = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const focused = useRef(false)
  useLayoutEffect(() => {
    if (!focused.current) {
      focused.current = true
      heading.current?.focus({ preventScroll: true })
    }
    const node = panel.current
    return () => {
      if (node?.contains(document.activeElement) === true) {
        requestAnimationFrame(() => {
          returnFocus(id)
        })
      }
    }
  }, [id])
  const stick = useStickToBottom(false)
  const composer = useRef<HTMLTextAreaElement>(null)
  const shown = useRef<ThreadData | null>(null)
  const find = useThreadFind(data, jump.find)
  const target = find.query === null ? (jump.unread ?? id) : find.found?.id
  const typing = useTyping(root.channel)
  const [canJumpToLatest, setCanJumpToLatest] = useState(false)
  const replyCount = data.replies.length
  const syncJumpVisibility = useCallback(() => {
    const el = stick.ref.current
    if (!el) {
      setCanJumpToLatest(false)
      return
    }
    setCanJumpToLatest(
      needsJumpToLatest({
        scrollHeight: el.scrollHeight,
        scrollTop: el.scrollTop,
        clientHeight: el.clientHeight,
        replies: replyCount,
      })
    )
  }, [stick, replyCount])
  const search = (query: string | null) => {
    find.update(query)
    if (query !== null && data.earlier) {
      router.replace(threadIn(base, id, { ...jump, all: true }), { scroll: false })
    }
  }
  useShortcut(
    'escape',
    find.query === null
      ? close
      : () => {
          find.update(null)
        },
    { description: 'Chiudi conversazione', allowInInput: false }
  )
  useLayoutEffect(() => {
    const el = stick.ref.current
    if (el) {
      const opening = shown.current === null
      shown.current = data
      if (opening) {
        if (target !== undefined && target !== root.id) {
          revealMessage(el, target)
        }
      } else if (find.query === null) {
        stick.settle()
      }
    }
    const frame = el ? requestAnimationFrame(syncJumpVisibility) : null
    return () => {
      if (frame !== null) {
        cancelAnimationFrame(frame)
      }
    }
  }, [stick, data, target, root.id, find.query, syncJumpVisibility])
  useLayoutEffect(() => {
    const el = stick.ref.current
    let frame: number | null = null
    if (find.found && el) {
      revealMessage(el, find.found.id)
      frame = requestAnimationFrame(syncJumpVisibility)
    }
    return () => {
      if (frame !== null) {
        cancelAnimationFrame(frame)
      }
    }
  }, [stick, find.found, syncJumpVisibility])
  useLayoutEffect(() => {
    const el = stick.ref.current
    const observer = el && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncJumpVisibility) : null
    if (observer && el) {
      observer.observe(el)
      if (content.current) {
        observer.observe(content.current)
      }
    }
    return () => {
      observer?.disconnect()
    }
  }, [stick, syncJumpVisibility])
  const handleScroll = (event: UIEvent<HTMLDivElement>) => {
    stick.handleScroll(event)
    syncJumpVisibility()
  }
  return (
    <div ref={panel} className="contents">
      <div className="panel-header gap-2 sm:px-4">
        <h2 ref={heading} tabIndex={-1} className="min-w-0 flex-1 rounded-md text-[16px] font-semibold tracking-tight">
          {data.task ? 'Task' : 'Conversazione'}
          <Link
            href={channelPath(space, root.channel)}
            className="text-muted-foreground hover:text-primary mt-0.5 flex max-w-full items-center gap-1 text-[12px] leading-4 font-medium"
          >
            <span className="truncate">#{root.channel}</span>
            <ExternalLink className="size-3 shrink-0" />
          </Link>
        </h2>
        <button
          type="button"
          className="icon-btn"
          aria-pressed={find.query !== null}
          title="Cerca nella conversazione"
          aria-label="Cerca nella conversazione"
          onClick={() => {
            search(find.query === null ? '' : null)
          }}
        >
          <Search />
        </button>
        <NotificationBoundary>
          <Suspense fallback={null}>
            <ResolvedNotificationControl viewer={viewer.handle} id={root.id} channel={root.channel} notifications={notifications} />
          </Suspense>
        </NotificationBoundary>
        <button
          type="button"
          className="icon-btn"
          title="Copia link"
          aria-label="Copia link"
          onClick={() => {
            void copyLink(openPath(space, id))
          }}
        >
          <Copy />
        </button>
        <CloseLink href={closeHref} />
      </div>
      <ThreadFind find={find} more={data.earlier} />
      <div className="scroll-pane py-2" ref={stick.ref} onScroll={handleScroll}>
        <div ref={content}>
          <ThreadMessage
            message={root}
            highlight={find.found?.id === root.id}
            match={find.term}
            directory={directory}
            readOnly={readOnly}
          />
          {data.task && (
            <TaskDetails
              task={data.task}
              base={base}
              dependencies={data.dependencies}
              decisions={data.decisions}
              directory={directory}
              tasks={tasks}
              viewer={viewer.handle}
              readOnly={readOnly}
              onAnswer={() => composer.current?.focus()}
            />
          )}
          <div className="mx-5 mt-1 flex items-center gap-3 py-2">
            <h3 className="text-muted-foreground shrink-0 text-[12px] font-medium">{repliesLabel(data)}</h3>
            <span className="bg-border h-px flex-1" />
            {canJumpToLatest && (
              <button
                className="filter-btn"
                type="button"
                onClick={() => {
                  find.update(null)
                  stick.follow()
                  setCanJumpToLatest(false)
                }}
              >
                <ArrowDown />
                Ultima risposta
              </button>
            )}
          </div>
          {data.earlier && (
            <Link
              href={threadIn(base, id, { ...jump, replies: (jump.replies ?? 1) + 1 })}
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
                <div className="text-primary mx-5 flex items-center gap-2 text-[12px] font-medium">
                  <span className="bg-primary/30 h-px flex-1" />
                  Da leggere
                  <span className="bg-primary/30 h-px flex-1" />
                </div>
              )}
              <ThreadMessage message={reply} highlight={target === reply.id} match={find.term} directory={directory} readOnly={readOnly} />
            </Fragment>
          ))}
        </div>
      </div>
      <div className="shrink-0 px-5">
        <TypingStatus items={typing} thread={root.id} />
      </div>
      {!readOnly && (
        <ReplyComposer
          key={root.id}
          channel={root.channel}
          thread={root.id}
          field={composer}
          viewer={viewer}
          directory={directory}
          scheduledFiles={scheduledFiles}
          externalSync={externalSync}
          onPosted={() => {
            stick.follow()
          }}
        />
      )}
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

const NotificationBoundary = catchError(() => null)

const ResolvedNotificationControl = ({
  viewer,
  id,
  channel,
  notifications,
}: {
  id: string
  channel: string
  viewer: string
  notifications: Promise<ThreadNotifications | null>
}) => {
  const resolved = use(notifications)
  return resolved === null ? null : <ThreadNotificationControl viewer={viewer} id={id} channel={channel} resolved={resolved} />
}

const notificationIcon = (state: ThreadNotificationState) => {
  if (state === 'followed') {
    return <BellRing />
  }
  if (state === 'inherited') {
    return <Bell />
  }
  return <BellOff />
}

const temporaryMutes = new Map<string, boolean>()

const isMuted = (key: string) => {
  try {
    return temporaryMutes.get(key) ?? localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

const rememberMute = (key: string, muted: boolean) => {
  try {
    if (muted) {
      localStorage.setItem(key, '1')
    } else {
      localStorage.removeItem(key)
    }
    temporaryMutes.delete(key)
  } catch {
    temporaryMutes.set(key, muted)
  }
  window.dispatchEvent(new Event('tboard:mute'))
}

const subscribeMute = (update: () => void) => {
  window.addEventListener('storage', update)
  window.addEventListener('tboard:mute', update)
  return () => {
    window.removeEventListener('storage', update)
    window.removeEventListener('tboard:mute', update)
  }
}

const ThreadNotificationControl = ({
  viewer,
  id,
  channel,
  resolved,
}: {
  viewer: string
  id: string
  channel: string
  resolved: ThreadNotifications
}) => {
  const space = useSpace()
  const [changing, start] = useTransition()
  const muteKey = `tboard:mute:${viewer}:${space}:${id}`
  const locallyMuted = useSyncExternalStore(
    subscribeMute,
    () => isMuted(muteKey),
    () => false
  )
  useLayoutEffect(() => {
    if (resolved.state === 'followed' && isMuted(muteKey)) {
      rememberMute(muteKey, false)
    }
  }, [muteKey, resolved.state])
  const [optimistic, setOptimistic] = useOptimistic<ThreadNotificationState | null>(null)
  const state = effectiveThreadNotification(resolved, locallyMuted, optimistic)
  const view = threadNotificationView(state, resolved.channelFollowed, channel)
  const change = (action: ThreadNotificationAction, notice: string) => {
    start(async () => {
      setOptimistic(action === 'follow' ? 'followed' : 'muted')
      const result = await attempt(async () => await updateInbox({ space, id, action }))
      if (!result.ok) {
        toast(result.error)
        return
      }
      rememberMute(muteKey, action === 'unfollow' && resolved.channelFollowed)
      toast(notice)
    })
  }
  return (
    <Menu>
      <MenuTrigger
        aria-label={view.label}
        title={view.label}
        disabled={changing}
        className={cn('icon-btn', state === 'followed' && 'bg-accent text-primary')}
      >
        {notificationIcon(state)}
      </MenuTrigger>
      <MenuContent className="surface menu" align="end" sideOffset={5} collisionPadding={8}>
        <p className="subtle border-b px-2.5 py-1.5 text-xs">{view.status}</p>
        {view.choices.map((choice) => (
          <MenuItem
            key={choice.action}
            value={choice.title}
            onSelect={() => {
              change(choice.action, choice.notice)
            }}
            className="menu-item"
          >
            {choice.action === 'follow' ? <BellRing /> : <BellOff />}
            {choice.title}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}
