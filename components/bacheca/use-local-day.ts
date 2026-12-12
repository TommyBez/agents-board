'use client'

import { useSyncExternalStore } from 'react'
import { localDate } from '@/lib/tasks/fields'

function subscribe(onDayChange: () => void) {
  let timer: ReturnType<typeof setTimeout>
  function schedule() {
    clearTimeout(timer)
    const midnight = new Date()
    midnight.setHours(24, 0, 0, 0)
    timer = setTimeout(tick, Math.max(100, midnight.getTime() - Date.now()))
  }
  function tick() {
    onDayChange()
    schedule()
  }
  document.addEventListener('visibilitychange', tick)
  schedule()
  return () => {
    document.removeEventListener('visibilitychange', tick)
    clearTimeout(timer)
  }
}

// Render UTC until the browser can supply the viewer's calendar. Switch all
// clocks and day dividers together, then advance relative dates at local midnight.
export function useLocalDay() {
  return useSyncExternalStore(
    subscribe,
    () => localDate(),
    () => null,
  )
}
