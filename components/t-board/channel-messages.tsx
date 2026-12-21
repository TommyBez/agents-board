'use client'

import { ArrowDown, Hash, LoaderCircle } from 'lucide-react'
import Link, { useLinkStatus } from 'next/link'
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { MAX_STREAM_PAGES } from '@/lib/board/limits'
import { pagedPath } from '@/lib/channels/routes'
import type { ChatThread, Directory, NamedActor, Page } from '@/lib/types'
import { cn } from '@/lib/utils'

import { DayBreak, useLocalDay } from './dates'
import { Empty } from './empty'
import { FeedMessage } from './message-item'
import { useTyping } from './typing'
import { useStickToBottom } from './use-stick-to-bottom'

interface ChannelMessagesProps {
  channel: string
  page: Page<ChatThread>
  pages: number
  directory: Promise<Directory>
  base: string
  viewer: NamedActor
}

interface Anchor {
  pages: number
  top: number
  height: number
}

export const ChannelMessages = ({ channel, page, pages, directory, base, viewer }: ChannelMessagesProps) => {
  const today = useLocalDay()
  const typing = useTyping(channel)
  const threads = useMemo(() => page.items.toSorted((a, b) => a.root.createdAt.localeCompare(b.root.createdAt)), [page.items])
  const stick = useStickToBottom(true)
  const anchor = useRef<Anchor | null>(null)
  const [unseen, setUnseen] = useState(false)
  const latest = threads.at(-1)?.root
  const seen = useRef(latest?.id)
  const mine = latest?.author.handle === viewer.handle
  const bottom = () => {
    stick.follow()
    setUnseen(false)
  }
  useLayoutEffect(() => {
    if (!latest || latest.id === seen.current) {
      return
    }
    seen.current = latest.id
    if (mine || stick.isFollowing()) {
      bottom()
    } else {
      setUnseen(true)
    }
  }, [latest?.id])
  useLayoutEffect(() => stick.settle(), [stick, typing, today])
  useLayoutEffect(() => {
    const el = stick.ref.current
    if (!el || !anchor.current || anchor.current.pages === pages) {
      return
    }
    el.scrollTop = anchor.current.top + (el.scrollHeight - anchor.current.height)
    anchor.current = null
  }, [stick, pages])
  return (
    <>
      <div
        className="scroll-pane [overflow-anchor:none]"
        ref={stick.ref}
        aria-label={`Messaggi in #${channel}`}
        onScroll={(event) => {
          stick.onScroll(event)
          if (stick.isFollowing() && unseen) {
            setUnseen(false)
          }
        }}
      >
        <div className={cn('flex min-h-full flex-col py-3', !threads.length && 'justify-center')}>
          {page.next && pages < MAX_STREAM_PAGES && (
            <Link
              href={pagedPath(base, pages + 1)}
              replace
              scroll={false}
              prefetch={false}
              className="button small mx-auto my-2 flex w-fit"
              onNavigate={() => {
                const el = stick.ref.current
                if (el) {
                  anchor.current = { pages, top: el.scrollTop, height: el.scrollHeight }
                }
              }}
            >
              Carica messaggi precedenti
              <LoadingHint />
            </Link>
          )}
          {threads.length === 0 && <Empty icon={Hash} title={`Nessun messaggio in #${channel}`} />}
          {threads.map((row, index) => (
            <Fragment key={row.root.id}>
              <DayBreak at={row.root.createdAt} previous={threads[index - 1]?.root.createdAt} />
              <FeedMessage summary={row} typing={typing} directory={directory} base={base} pages={pages} />
            </Fragment>
          ))}
        </div>
      </div>
      {unseen && (
        <div className="relative flex justify-center">
          <button type="button" className="button primary small absolute bottom-2 z-10 rounded-full shadow-md" onClick={bottom}>
            <ArrowDown />
            Nuovi messaggi
          </button>
        </div>
      )}
    </>
  )
}

const LoadingHint = () => {
  const { pending } = useLinkStatus()
  return <LoaderCircle aria-hidden data-pending={pending || undefined} className="animate-spin opacity-0 data-pending:opacity-100" />
}
