'use client'

import { ArrowDown, Hash, LoaderCircle } from 'lucide-react'
import Link, { useLinkStatus } from 'next/link'
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { MAX_STREAM_PAGES } from '@/lib/board/limits'
import { pagedPath } from '@/lib/channels/routes'
import type { ChatThread } from '@/lib/messages/queries'
import type { Page } from '@/lib/types'
import { cn } from '@/lib/utils'

import { DayBreak, useLocalDay } from './dates'
import { Empty } from './empty'
import { FeedMessage } from './message-item'
import { useView } from './thread-link'
import { useTyping } from './typing'
import { useStickToBottom } from './use-stick-to-bottom'
import { useViewer } from './workspace-data'

interface ChannelMessagesProps {
  channel: string
  page: Page<ChatThread>
  pages: number
}

export const ChannelMessages = ({ channel, page, pages }: ChannelMessagesProps) => {
  const view = useView()
  const viewer = useViewer()
  const today = useLocalDay()
  const typing = useTyping(channel)
  const threads = useMemo(() => page.items.toSorted((a, b) => a.root.createdAt.localeCompare(b.root.createdAt)), [page.items])
  const stick = useStickToBottom(true)
  const latest = threads.at(-1)?.root
  const latestId = latest?.id
  const mine = latest?.author.handle === viewer.handle
  const [reading, setReading] = useState({ latestId, following: true, unseen: false })
  if (latestId !== undefined && latestId !== reading.latestId) {
    const following = mine || reading.following
    setReading({ latestId, following, unseen: !following })
  }
  const bottom = () => {
    stick.handleFollow()
    setReading((current) => ({ ...current, following: true, unseen: false }))
  }
  const settled = useRef({ latestId, typing, today })
  useLayoutEffect(() => {
    const arrived = latestId !== undefined && latestId !== settled.current.latestId
    settled.current = { latestId, typing, today }
    if (arrived && mine) {
      stick.handleFollow()
    } else {
      stick.settle()
    }
  }, [stick, latestId, mine, typing, today])
  useLayoutEffect(() => {
    stick.restorePosition(pages)
  }, [stick, pages])
  return (
    <>
      <div
        className="scroll-pane [overflow-anchor:none]"
        ref={stick.ref}
        aria-label={`Messaggi in #${channel}`}
        onScroll={(event) => {
          stick.handleScroll(event)
          const following = stick.isFollowing()
          setReading((current) =>
            current.following === following ? current : { ...current, following, unseen: current.unseen && !following }
          )
        }}
      >
        <div className={cn('flex min-h-full flex-col py-3', !threads.length && 'justify-center')}>
          {page.next !== null && pages < MAX_STREAM_PAGES && (
            <Link
              href={pagedPath(view, pages + 1)}
              replace
              scroll={false}
              prefetch={false}
              className="button small mx-auto my-2 flex w-fit"
              onNavigate={() => {
                stick.holdPosition(pages)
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
              <FeedMessage summary={row} typing={typing} pages={pages} />
            </Fragment>
          ))}
        </div>
      </div>
      {reading.unseen && (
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
