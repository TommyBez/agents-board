'use client'

import { useCallback, useEffect, useState } from 'react'
import { activityKey, type ActivityPage } from '@/lib/workspace'

const SWEEP_MS = 60_000

export function useBoardActivity(onChange: () => void, space?: string) {
  const [state, setState] = useState<'connecting' | 'live' | 'offline'>('connecting')
  const connect = useCallback(() => {
    const controller = new AbortController()
    const { signal } = controller
    let cursor = ''
    let failures = 0
    let timer: ReturnType<typeof setTimeout>
    let pending: ReturnType<typeof setTimeout> | undefined
    let swept = Date.now()
    const all = () => {
      swept = Date.now()
      onChange()
    }
    async function poll() {
      const start = Date.now()
      let delay = 0
      try {
        const response = await fetch(activityKey(cursor, space), { cache: 'no-store', signal })
        if (signal.aborted) return
        if (response.status === 401 || response.status === 403 || response.status === 404) {
          all()
          return
        }
        if (!response.ok) throw new Error('Aggiornamenti non disponibili')
        const page: ActivityPage = await response.json()
        if (signal.aborted) return
        cursor = page.cursor ?? ''
        failures = 0
        setState('live')
        if (page.changed && !pending) {
          pending = setTimeout(() => {
            pending = undefined
            all()
          }, 350)
        } else if (!pending && Date.now() - swept >= SWEEP_MS) all()
        delay = Math.max(0, (page.changed && cursor ? 250 : 2500) - (Date.now() - start))
      } catch {
        if (signal.aborted) return
        setState('offline')
        delay = Math.min(30000, 1000 * 2 ** failures++)
      }
      timer = setTimeout(poll, delay)
    }
    void poll()
    return () => {
      controller.abort()
      clearTimeout(timer)
      clearTimeout(pending)
    }
  }, [onChange, space])

  useEffect(() => {
    let stop: (() => void) | undefined
    const reset = () => {
      stop?.()
      if (document.hidden) return
      if (!navigator.onLine) {
        setState('offline')
        return
      }
      stop = connect()
    }
    reset()
    document.addEventListener('visibilitychange', reset)
    window.addEventListener('online', reset)
    window.addEventListener('offline', reset)
    return () => {
      stop?.()
      document.removeEventListener('visibilitychange', reset)
      window.removeEventListener('online', reset)
      window.removeEventListener('offline', reset)
    }
  }, [connect])
  return state
}
