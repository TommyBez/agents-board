'use client'

import { AlarmClock, CheckCheck } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'

import { Skeleton, SkeletonStatus } from '@/components/skeleton'
import { ErrorNote } from '@/components/ui/error-note'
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
  const [loaded, setLoaded] = useState(false)
  const [extraNext, setExtraNext] = useState<string | null>(null)
  const [error, setError] = useState<{ message: string; stale: boolean; denied: boolean } | null>(null)
  const [loading, start] = useTransition()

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
            setLoaded(false)
            setExtraNext(null)
          } else {
            setExtra((current) => current.map(markRowRead))
          }
        }
      }),
    [space, view]
  )

  const initialIds = new Set(rows.map((row) => row.id))
  const combined = [...rows, ...extra.filter((row) => !initialIds.has(row.id))]
  const cursor = loaded ? extraNext : next

  const loadMore = () => {
    if (cursor === null || loading) {
      return
    }
    setError(null)
    start(async () => {
      try {
        const query = new URLSearchParams({ view, after: cursor })
        const response = await fetch(`/api/spazi/${space}/inbox?${query}`, { cache: 'no-store' })
        if (response.ok) {
          const page = inboxPageSchema.parse(await response.json())
          setExtra((current) => {
            const seen = new Set(current.map((item) => item.id))
            return [...current, ...page.items.filter((item) => !seen.has(item.id))]
          })
          setLoaded(true)
          setExtraNext(page.next)
          return
        }
        if (response.status === 400) {
          setError({ message: 'L’elenco è cambiato. Ricarica per continuare.', stale: true, denied: false })
          return
        }
        if ([401, 403, 404].includes(response.status)) {
          setError({ message: 'Posta non disponibile.', stale: false, denied: true })
          return
        }
        setError({ message: 'Aggiornamento non riuscito.', stale: false, denied: false })
      } catch {
        setError({ message: 'Aggiornamento non riuscito.', stale: false, denied: false })
      }
    })
  }

  const reload = () => {
    setExtra([])
    setLoaded(false)
    setExtraNext(null)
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
      loadMore()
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
            <ErrorNote error={error.message} retry={error.denied ? undefined : retryError} />
          </div>
        )}
        {cursor !== null && error?.denied !== true && (
          <div className="pt-4">
            <button type="button" className="button small mx-auto flex" disabled={loading} onClick={loadMore}>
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
