'use client'

import { RefreshCw } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { startTransition, useEffect, useState, useTransition } from 'react'
import { z } from 'zod/mini'

import type { ActivityPage } from '@/lib/types'
import { cn } from '@/lib/utils'

const activityPage: z.ZodMiniType<ActivityPage> = z.object({ cursor: z.nullable(z.string()), changed: z.boolean() })

type Status = 'connecting' | 'live' | 'offline'

const STATUS_LABELS: Record<Status, string> = { connecting: 'Connessione…', live: 'In tempo reale', offline: 'Riconnessione…' }

const CHANGE_PAUSE_MS = 1000
const SWEEP_MS = 60_000
const MAX_BACKOFF_MS = 30_000

export const LiveUpdates = ({ space }: { space?: string }) => {
  const router = useRouter()
  const [status, setStatus] = useState<Status>('connecting')
  useEffect(() => {
    const refresh = () => {
      startTransition(() => {
        router.refresh()
      })
    }
    let cursor = ''
    let failures = 0
    let controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let sweep: ReturnType<typeof setInterval> | undefined
    const pollAfter = (delay: number, signal: AbortSignal) => {
      timer = setTimeout(() => {
        void poll(signal)
      }, delay)
    }
    const backOff = (signal: AbortSignal) => {
      setStatus('offline')
      const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** failures)
      failures += 1
      pollAfter(delay, signal)
    }
    const poll = async (signal: AbortSignal) => {
      const query = new URLSearchParams(space === undefined ? {} : { space })
      if (cursor) {
        query.set('after', cursor)
      }
      try {
        const response = await fetch(`/api/activity?${query}`, { signal, cache: 'no-store' })
        if (signal.aborted) {
          return
        }
        if (response.status === 204) {
          pollAfter(CHANGE_PAUSE_MS, signal)
          return
        }
        if (!response.ok) {
          if (!failures) {
            refresh()
          }
          backOff(signal)
          return
        }
        const page = activityPage.parse(await response.json())
        if (signal.aborted) {
          return
        }
        cursor = page.cursor ?? ''
        failures = 0
        setStatus('live')
        if (page.changed) {
          refresh()
        }
        pollAfter(page.changed ? CHANGE_PAUSE_MS : 0, signal)
      } catch {
        if (!signal.aborted) {
          backOff(signal)
        }
      }
    }
    const stop = () => {
      controller.abort()
      clearTimeout(timer)
      clearInterval(sweep)
    }
    const start = () => {
      stop()
      if (document.visibilityState === 'hidden') {
        return
      }
      if (!navigator.onLine) {
        setStatus('offline')
        return
      }
      failures = 0
      setStatus(cursor ? 'live' : 'connecting')
      controller = new AbortController()
      sweep = setInterval(refresh, SWEEP_MS)
      void poll(controller.signal)
    }
    start()
    document.addEventListener('visibilitychange', start)
    window.addEventListener('online', start)
    window.addEventListener('offline', start)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', start)
      window.removeEventListener('online', start)
      window.removeEventListener('offline', start)
    }
  }, [router, space])
  if (space !== undefined) {
    return <SpaceStatus paused={status === 'offline'} />
  }
  return (
    <span className="text-sidebar-muted flex items-center gap-1.5 text-xs">
      <span className={cn('size-1.5 rounded-full', status === 'live' ? 'bg-emerald-500' : 'bg-amber-500')} />
      {STATUS_LABELS[status]}
    </span>
  )
}

const SpaceStatus = ({ paused }: { paused: boolean }) => {
  const router = useRouter()
  const [refreshing, refresh] = useTransition()
  return (
    <span className="flex items-center gap-1.5">
      {paused && <output className="text-xs font-medium text-amber-900">Aggiornamenti in pausa</output>}
      <button
        aria-label="Aggiorna attività"
        className="icon-btn"
        type="button"
        onClick={() => {
          refresh(() => {
            router.refresh()
          })
        }}
      >
        <RefreshCw className={refreshing ? 'animate-spin' : ''} />
      </button>
    </span>
  )
}
