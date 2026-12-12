'use client'

import { useMemo, useSyncExternalStore } from 'react'
import { useEnvironment } from './environment'
import { localDate } from './format'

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

const hour = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' })
const day = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' })
const year = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric' })
const dateTime = new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium', timeStyle: 'short' })

function formats(today: string | null) {
  const iso = (value: string) => new Date(value).toISOString()
  const dateKey = (value: string) => (today ? localDate(new Date(value)) : iso(value).slice(0, 10))
  const time = (value: string) => (today ? hour.format(new Date(value)) : iso(value).slice(11, 16) + ' UTC')
  const yesterday = today ? new Date(today + 'T12:00:00') : null
  yesterday?.setDate(yesterday.getDate() - 1)
  const dayLabel = (value: string) => {
    const key = dateKey(value)
    if (!today) return key
    if (key === today) return 'Oggi'
    if (yesterday && key === localDate(yesterday)) return 'Ieri'
    return (key.slice(0, 4) === today.slice(0, 4) ? day : year).format(new Date(value))
  }
  return {
    dateKey,
    time,
    dayLabel,
    fullDate: (value: string) => (today ? dateTime.format(new Date(value)) : iso(value)),
    shortDate: (value: string) => (dateKey(value) === today ? time(value) : dayLabel(value)),
    /** A calendar date without a time, such as a due date. */
    dueDay: (date: string) => (today ? dayLabel(date + 'T12:00:00') : date),
  }
}

/** Date formats that stay in UTC until the browser supplies the viewer's calendar, so server and client render alike. */
export function useDates() {
  const { today } = useEnvironment()
  return useMemo(() => formats(today), [today])
}

export function DayBreak({ at, previous }: { at: string; previous?: string }) {
  const { dateKey, dayLabel } = useDates()
  if (previous && dateKey(previous) === dateKey(at)) return null
  return (
    <div className="flex items-center gap-3 px-5 py-3 sm:px-6">
      <span className="h-px flex-1 bg-border" />
      <time className="text-[12px] font-medium text-muted-foreground" dateTime={at}>
        {dayLabel(at)}
      </time>
      <span className="h-px flex-1 bg-border" />
    </div>
  )
}
