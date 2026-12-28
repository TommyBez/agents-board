'use client'

import { AlarmClock, CheckCheck } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

import { Skeleton, SkeletonStatus } from '@/components/skeleton'
import { ErrorNote } from '@/components/ui/error-note'
import { collectPages } from '@/lib/board/pages'
import type { InboxRow as Row, InboxView } from '@/lib/inbox/model'

import { Empty } from './empty'
import { inboxPageSchema } from './inbox-page'
import { InboxRow } from './inbox-row'
import { ROW_LIST } from './row-layout'
import { useSpace } from './use-space'

const EMPTY_TITLES: Record<InboxView, string> = {
  all: 'Posta vuota',
  unread: 'Hai letto tutto',
  snoozed: 'Nessuna conversazione posticipata',
}

interface InboxListProps {
  feed: string | null
  view: InboxView
  rows: Row[]
  next: string | null
}

export const InboxList = ({ view, rows, next, feed }: InboxListProps) => {
  const space = useSpace()
  const router = useRouter()
  const [extra, setExtra] = useState<Row[]>([])
  const [depth, setDepth] = useState(0)
  const [loaded, setLoaded] = useState<{ feed: string | null; after: string; next: string | null; depth: number } | null>(null)
  const [error, setError] = useState<{ message: string; stale: boolean; denied?: boolean } | null>(null)

  if (next === null && depth > 0) {
    setDepth(0)
    setLoaded(null)
    setExtra([])
    setError(null)
  }
  const active = loaded?.after === next && loaded.feed === feed ? loaded : null
  const cursor = active ? active.next : next
  const count = active?.depth ?? 0
  const loading = cursor !== null && count < depth && error === null

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const load = async () => {
      if (!loading || cursor === null || next === null) {
        return
      }
      const fetchPage = async (after = cursor) => {
        const query = new URLSearchParams({ view, after })
        const response = await fetch(`/api/spazi/${space}/inbox?${query}`, { cache: 'no-store', signal })
        if (!response.ok) {
          throw new Error('Inbox unavailable', { cause: response })
        }
        const page = inboxPageSchema.parse(await response.json())
        return { items: page.items, cursor: page.next }
      }
      const page = await collectPages(fetchPage, { cursor, maxPages: depth - count })
      if (signal.aborted) {
        return
      }
      setExtra((previous) => {
        const items = count === 0 ? [] : previous
        const byId = new Map(items.map((item) => [item.id, item]))
        for (const item of page.items) {
          if ((byId.get(item.id)?.version ?? -1) <= item.version) {
            byId.set(item.id, item)
          }
        }
        return [...byId.values()]
      })
      setLoaded({ feed, after: next, next: page.next, depth })
    }
    load().catch((error_: unknown) => {
      if (signal.aborted) {
        return
      }
      const status = error_ instanceof Error && error_.cause instanceof Response ? error_.cause.status : null
      if (status === 400) {
        setError({ message: 'L’elenco è cambiato. Ricarica per continuare.', stale: true })
      } else if (status === 401 || status === 403 || status === 404) {
        setError({ message: 'Posta non disponibile.', stale: false, denied: true })
      } else {
        setError({ message: 'Aggiornamento non riuscito.', stale: false })
      }
    })
    return () => {
      controller.abort()
    }
  }, [count, cursor, depth, feed, loading, next, space, view])

  const initialIds = new Set(rows.map((row) => row.id))
  const combined = next === null ? rows : [...rows, ...extra.filter((row) => !initialIds.has(row.id))]

  const reload = () => {
    setExtra([])
    setLoaded(null)
    setDepth(0)
    setError(null)
    router.refresh()
  }

  const retryError = () => {
    if (error?.stale === true) {
      reload()
    } else {
      setError(null)
    }
  }

  return (
    <div className="scroll-pane">
      <div className="mx-auto max-w-[980px] px-4 py-5 sm:px-7">
        {combined.length > 0 ? (
          <div className={ROW_LIST}>
            {combined.map((row) => (
              <InboxRow key={row.id} row={row} view={view} />
            ))}
          </div>
        ) : (
          <div className="pt-[12vh]">
            <Empty icon={view === 'snoozed' ? AlarmClock : CheckCheck} title={EMPTY_TITLES[view]} />
          </div>
        )}
        {error !== null && (
          <div className="pt-4">
            <ErrorNote error={error.message} retry={error.denied === true ? undefined : retryError} />
          </div>
        )}
        {cursor !== null && error === null && (
          <div className="pt-4">
            <button
              type="button"
              className="button small mx-auto flex"
              disabled={loading}
              onClick={() => {
                setDepth(depth + 1)
              }}
            >
              {loading ? 'Caricamento…' : 'Carica altre conversazioni'}
            </button>
            {loading && (
              <SkeletonStatus className="mt-3 space-y-2.5 px-4 py-2" label="Caricamento della posta…">
                <Skeleton className="w-2/3" />
                <Skeleton className="w-1/2" />
              </SkeletonStatus>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
