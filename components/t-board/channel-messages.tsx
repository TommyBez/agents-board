'use client'

import { ArrowDown, Hash, LoaderCircle } from 'lucide-react'
import Link, { useLinkStatus } from 'next/link'
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { MAX_STREAM_PAGES } from '@/lib/board/limits'
import { pagedPath } from '@/lib/spaces/routes'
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
  readOnly: boolean
}

export const ChannelMessages = ({ channel, page, pages, directory, base, viewer, readOnly }: ChannelMessagesProps) => {
  const today = useLocalDay()
  const typing = useTyping(channel)
  const threads = useMemo(() => page.items.toSorted((a, b) => a.root.createdAt.localeCompare(b.root.createdAt)), [page.items])
  const stick = useStickToBottom(true)
  const settled = useRef({ typing, today })
  const latest = threads.at(-1)?.root
  const latestId = latest?.id
  const seen = useRef(latestId)
  const mine = latest?.author.handle === viewer.handle
  const [reading, setReading] = useState({ latestId, following: true, unseen: false })
  if (latestId !== undefined && latestId !== reading.latestId) {
    const following = mine || reading.following
    setReading({ latestId, following, unseen: !following })
  }
  const bottom = () => {
    stick.follow()
    setReading((current) => ({ ...current, following: true, unseen: false }))
  }
  useLayoutEffect(() => {
    if (latestId === undefined || latestId === seen.current) {
      return
    }
    seen.current = latestId
    if (mine || stick.isFollowing()) {
      stick.follow()
    }
  }, [stick, latestId, mine])
  useLayoutEffect(() => {
    stick.settle()
  }, [stick])
  useLayoutEffect(() => {
    if (settled.current.typing !== typing || settled.current.today !== today) {
      settled.current = { typing, today }
      stick.settle()
    }
  }, [stick, typing, today])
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
              href={pagedPath(base, pages + 1)}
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
              <FeedMessage summary={row} typing={typing} directory={directory} base={base} pages={pages} readOnly={readOnly} />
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
