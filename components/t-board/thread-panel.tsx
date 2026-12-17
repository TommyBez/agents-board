'use client'

import Link from 'next/link'
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useShortcut } from '@ui-sdk/react/shortcuts'
import { toast } from '@ui-sdk/react/toast'
import { ArrowDown, Bell, BellOff, BellRing, BookmarkPlus, Bot, Copy, Ellipsis, ExternalLink, Search, X } from 'lucide-react'
import { ErrorNote } from '@/components/ui/error-note'
import { useAction } from '@/components/ui/use-action'
import { channelPath, threadPath } from '@/lib/channels/routes'
import { inspectTaskBrief } from '@/lib/mcp/briefs'
import { ReplyComposer } from './composer'
import { DayBreak } from './dates'
import { useEnvironment } from './environment'
import { plural } from './format'
import { revealMessage, ThreadMessage } from './message-item'
import { useMutations, useSaveToInbox } from './mutations'
import { useRoute } from './navigation'
import { TaskDetails } from './task-details'
import { ThreadFind, useThreadFind } from './thread-find'
import { TypingStatus, useTyping } from './typing'
import { MessagesSkeleton } from './skeletons'
import { copyLink, copyWithNotice, More, Options } from './ui'
import { useStickToBottom } from './use-stick-to-bottom'
import { useFollowedChannels, useThread, useThreadFollow } from './workspace-data'

export function ThreadPanel({ id, standalone }: { id: string; standalone: boolean }) {
  const Heading = standalone ? 'h1' : 'h2'
  const RepliesHeading = standalone ? 'h2' : 'h3'
  const { viewer } = useEnvironment()
  const { openThread, jump } = useRoute()
  const list = useThread(id)
  const { data, failed: error, retry, more, loadingMore, next } = list
  const [catchUp, setCatchUp] = useState(false)
  const inbox = useAction()
  const { updateInbox } = useMutations()
  const save = useSaveToInbox(inbox)
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  const stick = useStickToBottom(false)
  const composer = useRef<HTMLTextAreaElement>(null)
  const positioned = useRef(false)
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
  const following = useThreadFollow(root?.id)
  const channels = useFollowedChannels()
  const followLabel = following ? 'Smetti di seguire la conversazione' : 'Segui conversazione'
  const copyBrief = () => {
    if (!data?.task) return
    const assignee = data.task.assignee
    const mine = assignee?.kind === 'external-agent' && assignee.via === viewer
    const brief = inspectTaskBrief(data.task.id, mine ? assignee.name : undefined)
    void copyWithNotice(brief, 'Contesto copiato', 'Copia non riuscita.')
  }
  useShortcut('escape', find.query !== null ? () => find.update(null) : close, { description: 'Chiudi conversazione', allowInInput: false })
  useLayoutEffect(() => {
    const el = stick.ref.current
    if (!data || !el) return
    if (catchUp && !more) {
      stick.follow()
      setCatchUp(false)
    } else if (!positioned.current) {
      if (missingTarget && more) return
      positioned.current = true
      if (target && target !== data.root.id) revealMessage(el, target)
    } else if (find.query === null) stick.settle()
  }, [stick, data, target, find.query, missingTarget, more, catchUp])
  useLayoutEffect(() => {
    if (find.target && stick.ref.current) revealMessage(stick.ref.current, find.target)
  }, [stick, find.target, find.term])

  const change = (action: 'follow' | 'unfollow', notice?: string) => {
    if (!root) return
    inbox.run(
      () => updateInbox({ id: root.id, action }),
      () => {
        if (notice) toast(notice)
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
              onClick={() => void copyLink(threadPath(root.channel, id))}
            >
              <Copy />
            </button>
            <Options
              disabled={inbox.pending}
              title="Opzioni conversazione"
              items={[
                { title: 'Cerca nella conversazione', icon: Search, run: () => find.update('') },
                !!data?.task && { title: 'Copia contesto per agente', icon: Bot, run: copyBrief },
                { title: 'Salva in posta', icon: BookmarkPlus, run: () => save(root.id) },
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
        !error && <MessagesSkeleton place="thread" count={4} className="min-h-0 flex-1 overflow-hidden" />
      ) : (
        <>
          <div className="scroll-pane py-2" ref={stick.ref} onScroll={stick.onScroll}>
            <ThreadMessage message={root} highlight={find.target === root.id} match={find.term} />
            {data.source && (
              <div className="mx-5 my-2 rounded-lg bg-sidebar p-3 text-sm">
                <p className="mb-1 text-muted-foreground">Discussione interna. Nessun contenuto viene copiato.</p>
                <Link href={data.source.href} className="font-semibold text-primary hover:underline">
                  Prepara risposta per {data.source.name} →
                </Link>
              </div>
            )}
            {data.task && (
              <TaskDetails task={data.task} dependencies={data.dependencies} onAnswer={() => composer.current?.focus()} />
            )}
            <div className="mx-5 mt-1 flex items-center gap-3 py-2">
              <RepliesHeading className="shrink-0 text-[12px] font-medium text-muted-foreground">
                {more
                  ? `${data.replies.length}+ risposte`
                  : data.replies.length
                    ? plural(data.replies.length, 'risposta', 'risposte')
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
                <DayBreak at={reply.createdAt} previous={(data.replies[index - 1] ?? root).createdAt} />
                {jump?.unread === reply.id && !find.term && (
                  <div className="mx-5 flex items-center gap-2 text-[12px] font-medium text-primary">
                    <span className="h-px flex-1 bg-primary/30" />
                    Da leggere
                    <span className="h-px flex-1 bg-primary/30" />
                  </div>
                )}
                <ThreadMessage message={reply} highlight={target === reply.id} match={find.term} />
              </Fragment>
            ))}
            {!error && <More list={list} label="Altre risposte" />}
          </div>
          <div className="shrink-0 px-5">
            <TypingStatus items={typing} thread={root.id} />
          </div>
          <ReplyComposer
            key={root.id}
            channel={root.channel}
            thread={root.id}
            field={composer}
            onPosted={() => {
              stick.follow()
              if (more) setCatchUp(true)
            }}
          />
        </>
      )}
    </>
  )
}
