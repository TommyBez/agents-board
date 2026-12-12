'use client'

import useSWR from 'swr'
import Link from 'next/link'
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useShortcut } from '@ui-sdk/react/shortcuts'
import { toast } from '@ui-sdk/react/toast'
import { ArrowDown, Bell, BellOff, BellRing, BookmarkPlus, Bot, Copy, Ellipsis, ExternalLink, Search, X } from 'lucide-react'
import { channelPath } from '@/lib/channels/policy'
import { updateInbox } from '@/lib/inbox/actions'
import { inspectTaskBrief } from '@/lib/mcp/briefs'
import { localDate } from '@/lib/tasks/fields'
import { DateLine } from './channel-view'
import { Composer } from './composer'
import { copyThreadLink, MessageItem } from './message-item'
import { useWorkspace } from './navigation'
import { ThreadFind, useThreadFind } from './thread-find'
import { TypingStatus, useTyping } from './typing'
import { TaskDetails } from './task-details'
import { ErrorNote, Loading, More, Options, useAction } from './ui'
import { useThread, useWorkspaceUpdates } from './workspace-data'

export function ThreadPanel({ id, standalone }: { id: string; standalone: boolean }) {
  const Heading = standalone ? 'h1' : 'h2'
  const RepliesHeading = standalone ? 'h2' : 'h3'
  const { viewer, openThread, jump } = useWorkspace()
  const list = useThread(id)
  const { data, failed: error, retry, more, loadingMore, next } = list
  const [catchUp, setCatchUp] = useState(false)
  const refresh = useWorkspaceUpdates()
  const inbox = useAction()
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  const scroller = useRef<HTMLDivElement>(null)
  const positioned = useRef(false)
  const stick = useRef(false)
  const close = () => openThread(null)
  const find = useThreadFind(data, jump?.match)
  const root = data?.root
  const target = find.query !== null ? find.target : (jump?.unread ?? id)
  const missingTarget = !!data && !!target && target !== data.root.id && !data.replies.some((reply) => reply.id === target)
  useEffect(() => {
    if (!more || loadingMore || error || !data) return
    if (missingTarget || find.term || catchUp) next()
  }, [more, loadingMore, error, data, missingTarget, find.term, catchUp, next])
  const typing = useTyping(root?.channel)
  const { data: following } = useSWR<boolean | null>(root ? '/api/follows?thread=' + encodeURIComponent(root.id) : null)
  const { data: channels } = useSWR<string[] | null>('/api/follows')
  const followLabel = following ? 'Smetti di seguire la conversazione' : 'Segui conversazione'
  const copyBrief = async () => {
    if (!data?.task) return
    const assignee = data.task.assignee
    try {
      await navigator.clipboard.writeText(inspectTaskBrief(data.task.id, assignee?.via === viewer ? assignee.name : undefined))
      toast('Contesto copiato')
    } catch {
      toast('Copia non riuscita.')
    }
  }
  useShortcut('escape', find.query !== null ? () => find.update(null) : close, { description: 'Chiudi conversazione', allowInInput: false })
  useLayoutEffect(() => {
    const el = scroller.current
    if (!data || !el) return
    if (catchUp && !more) {
      el.scrollTop = el.scrollHeight
      setCatchUp(false)
    } else if (!positioned.current) {
      if (missingTarget && more) return
      positioned.current = true
      if (target && target !== data.root.id)
        el.querySelector(`[data-message-id="${CSS.escape(target)}"]`)?.scrollIntoView({ block: 'center' })
    } else if (stick.current && find.query === null) el.scrollTop = el.scrollHeight
  }, [data, target, find.query, missingTarget, more, catchUp])
  useLayoutEffect(() => {
    if (find.target) scroller.current?.querySelector(`[data-message-id="${CSS.escape(find.target)}"]`)?.scrollIntoView({ block: 'center' })
  }, [find.target, find.term])

  const change = (action: 'follow' | 'unfollow' | 'add', notice?: string) => {
    if (!root) return
    inbox.run(
      () => updateInbox({ id: root.id, action }),
      () => {
        if (notice) toast(notice)
        void refresh.inbox()
      },
    )
  }
  return (
    <>
      <div className="panel-header gap-2 sm:px-4">
        <Heading ref={heading} tabIndex={-1} className="min-w-0 flex-1 rounded-md text-[16px] font-semibold tracking-tight">
          {data?.task ? 'Task' : 'Conversazione'}
          {root && (
            <Link
              href={channelPath(root.channel)}
              className="mt-0.5 flex max-w-full items-center gap-1 text-[12px] leading-4 font-medium text-muted-foreground hover:text-primary"
            >
              <span className="truncate">#{root.channel}</span>
              <ExternalLink className="size-3 shrink-0" />
            </Link>
          )}
        </Heading>
        {root && (
          <>
            {typeof following === 'boolean' && (
              <button
                type="button"
                className="icon-btn"
                aria-pressed={following}
                title={followLabel}
                aria-label={followLabel}
                disabled={inbox.pending}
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
              onClick={() => void copyThreadLink(root.channel, id)}
            >
              <Copy />
            </button>
            <Options
              disabled={inbox.pending}
              title="Opzioni conversazione"
              items={[
                { title: 'Cerca nella conversazione', icon: Search, run: () => find.update('') },
                !!data?.task && { title: 'Copia contesto per agente', icon: Bot, run: () => void copyBrief() },
                { title: 'Salva in posta', icon: BookmarkPlus, run: () => change('add', 'Salvato in posta') },
                following === false &&
                  !!channels?.includes(root.channel) && {
                    title: 'Silenzia conversazione',
                    icon: BellOff,
                    run: () => change('unfollow', 'Conversazione silenziata'),
                  },
              ]}
            >
              <Ellipsis />
            </Options>
          </>
        )}
        <button type="button" className="icon-btn" aria-label="Chiudi conversazione" title="Chiudi (Esc)" onClick={close}>
          <X className="size-[18px]" />
        </button>
      </div>
      <ThreadFind find={find} more={more} />
      <ErrorNote error={inbox.error} />
      {error && <ErrorNote error="Aggiornamento della conversazione non riuscito." retry={retry} />}
      {data === null ? (
        <div className="p-5">
          <ErrorNote error="Conversazione non disponibile." />
        </div>
      ) : !data || !root ? (
        !error && <Loading />
      ) : (
        <>
          <div
            className="scroll-pane py-2"
            ref={scroller}
            onScroll={(event) => {
              const el = event.currentTarget
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
            }}
          >
            <MessageItem message={root} highlight={find.target === root.id} match={find.term} />
            {data.task && (
              <TaskDetails
                task={data.task}
                dependencies={data.dependencies}
                ownText={root.author.handle === viewer && root.author.kind === 'human'}
              />
            )}
            <div className="mx-5 mt-1 flex items-center gap-3 py-2">
              <RepliesHeading className="shrink-0 text-[12px] font-medium text-muted-foreground">
                {data.replies.length || more
                  ? `${data.replies.length}${more ? '+' : ''} ${data.replies.length === 1 && !more ? 'risposta' : 'risposte'}`
                  : 'Nessuna risposta'}
              </RepliesHeading>
              <span className="h-px flex-1 bg-border" />
              {more && (
                <button
                  className="filter-btn"
                  type="button"
                  disabled={catchUp}
                  onClick={() => {
                    find.update(null)
                    setCatchUp(true)
                  }}
                >
                  <ArrowDown />
                  Ultima risposta
                </button>
              )}
            </div>
            {data.replies.map((reply, index) => (
              <Fragment key={reply.id}>
                {localDate(new Date((data.replies[index - 1] ?? root).createdAt)) !== localDate(new Date(reply.createdAt)) && (
                  <DateLine at={reply.createdAt} />
                )}
                {jump?.unread === reply.id && !find.term && (
                  <div className="mx-5 flex items-center gap-2 text-[12px] font-medium text-primary">
                    <span className="h-px flex-1 bg-primary/30" />
                    Da leggere
                    <span className="h-px flex-1 bg-primary/30" />
                  </div>
                )}
                <MessageItem message={reply} highlight={target === reply.id} match={find.term} />
              </Fragment>
            ))}
            {!error && <More list={list} label="Altre risposte" />}
          </div>
          <div className="shrink-0 px-5">
            <TypingStatus items={typing} thread={root.id} />
          </div>
          <Composer
            key={root.id}
            channel={root.channel}
            re={root.id}
            onPosted={() => {
              stick.current = true
              if (more) setCatchUp(true)
            }}
          />
        </>
      )}
    </>
  )
}
