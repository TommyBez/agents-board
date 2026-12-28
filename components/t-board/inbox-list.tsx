'use client'

import { AlarmClock, CheckCheck } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

import { Skeleton, SkeletonStatus } from '@/components/skeleton'
import { ErrorNote } from '@/components/ui/error-note'
import { collectPages } from '@/lib/board/pages'
import type { InboxChange, InboxRow as Row, InboxView } from '@/lib/inbox/model'

import { Empty } from './empty'
import { inboxPageSchema } from './inbox-page'
import { InboxRow } from './inbox-row'
import { subscribeInbox } from './kept-unread'
import { ROW_LIST } from './row-layout'
import { useSpace } from './use-space'

const EMPTY_TITLES: Record<InboxView, string> = {
  all: 'Posta vuota',
  unread: 'Hai letto tutto',
  snoozed: 'Nessuna conversazione posticipata',
}

const markRowRead = (row: Row): Row => ({ ...row, unread: 0, unreadFrom: null, unreadTask: null })

const applyToExtra = (items: Row[], row: Row, change: InboxChange, view: InboxView): Row[] => {
  if ('channel' in change) {
    return items
  }
  const present = items.some((item) => item.id === row.id)
  if (change.action === 'read') {
    return view === 'unread'
      ? items.filter((item) => item.id !== row.id)
      : items.map((item) => (item.id === row.id ? markRowRead(item) : item))
  }
  if (change.action === 'unread') {
    return items.map((item) => (item.id === row.id ? { ...item, unread: Math.max(item.unread, 1) } : item))
  }
  if (change.action === 'remove') {
    return items.filter((item) => item.id !== row.id)
  }
  if (change.action === 'snooze') {
    return view === 'snoozed'
      ? items.map((item) => (item.id === row.id ? { ...item, snoozed: change.until } : item))
      : items.filter((item) => item.id !== row.id)
  }
  if (change.action === 'unsnooze') {
    if (view === 'snoozed') {
      return items.filter((item) => item.id !== row.id)
    }
    if (present) {
      return items.map((item) => (item.id === row.id ? { ...item, snoozed: null } : item))
    }
    return [...items, { ...row, snoozed: null }].toSorted((a, b) => b.at.localeCompare(a.at))
  }
  if (change.action === 'add' && !present) {
    return [...items, row].toSorted((a, b) => b.at.localeCompare(a.at))
  }
  return items
}

interface InboxListProps {
  view: InboxView
  rows: Row[]
  next: string | null
}

export const InboxList = ({ view, rows, next }: InboxListProps) => {
  const space = useSpace()
  const router = useRouter()
  const [extra, setExtra] = useState<Row[]>([])
  const [depth, setDepth] = useState(0)
  const [loaded, setLoaded] = useState<{ after: string; next: string | null; depth: number } | null>(null)
  const [error, setError] = useState<{ message: string; stale: boolean; denied?: boolean } | null>(null)

  useEffect(
    () =>
      subscribeInbox((event) => {
        if (event.type === 'read') {
          setExtra((current) =>
            view === 'unread'
              ? current.filter((item) => item.id !== event.id)
              : current.map((item) => (item.id === event.id ? markRowRead(item) : item))
          )
        } else if (event.space === space) {
          if (view === 'unread') {
            setExtra([])
            setLoaded(null)
            setDepth(0)
          } else {
            setExtra((current) => current.map(markRowRead))
          }
        }
      }),
    [space, view]
  )

  if (next === null && depth > 0) {
    setDepth(0)
    setLoaded(null)
    setExtra([])
    setError(null)
  }
  const active = loaded?.after === next ? loaded : null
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
          byId.set(item.id, item)
        }
        return [...byId.values()]
      })
      setLoaded({ after: next, next: page.next, depth })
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
  }, [count, cursor, depth, loading, next, space, view])

  const initialIds = new Set(rows.map((row) => row.id))
  const combined = next === null ? rows : [...rows, ...extra.filter((row) => !initialIds.has(row.id))]

  const reload = () => {
    setExtra([])
    setLoaded(null)
    setDepth(0)
    setError(null)
    router.refresh()
  }

  const handleChanged = (row: Row, change: InboxChange) => {
    if (initialIds.has(row.id)) {
      return
    }
    setExtra((current) => applyToExtra(current, row, change, view))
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
              <InboxRow key={row.id} row={row} view={view} onChanged={handleChanged} />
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
