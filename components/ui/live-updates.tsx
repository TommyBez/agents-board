'use client'

import { useRouter } from 'next/navigation'
import { startTransition, useEffect, useRef, useState } from 'react'
import { z } from 'zod/mini'

import type { ActivityPage } from '@/lib/types'

const activityPage: z.ZodMiniType<ActivityPage> = z.object({ cursor: z.nullable(z.string()), changed: z.boolean() })

const CHANGE_PAUSE_MS = 1000
const SWEEP_MS = 60_000
const MAX_BACKOFF_MS = 30_000

export const LiveUpdates = ({ space, inboxCursor }: { space: string; inboxCursor?: string }) => {
  const router = useRouter()
  const [offline, setOffline] = useState(false)
  const cursor = useRef(inboxCursor ?? '')
  const inbox = inboxCursor !== undefined
  useEffect(() => {
    const refresh = () => {
      startTransition(() => {
        router.refresh()
      })
    }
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
      setOffline(true)
      const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** failures)
      failures += 1
      pollAfter(delay, signal)
    }
    const poll = async (signal: AbortSignal) => {
      const query = new URLSearchParams(cursor.current ? { after: cursor.current } : {})
      if (inbox) {
        query.set('feed', 'inbox')
      }
      try {
        const response = await fetch(`/api/spazi/${space}/activity?${query}`, { signal, cache: 'no-store' })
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
        cursor.current = page.cursor ?? ''
        failures = 0
        setOffline(false)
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
        setOffline(true)
        return
      }
      failures = 0
      setOffline(false)
      controller = new AbortController()
      if (!inbox) {
        sweep = setInterval(refresh, SWEEP_MS)
      }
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
  }, [router, space, inbox])
  return (
    !inbox &&
    offline && (
      <output className="text-sidebar-muted flex items-center gap-1.5 px-2.5 pb-1 text-xs">
        <span className="size-1.5 rounded-full bg-amber-500" />
        Riconnessione…
      </output>
    )
  )
}
