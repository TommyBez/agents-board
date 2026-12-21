import { useMemo, useSyncExternalStore } from 'react'

import { localDate } from './format'

const subscribe = (onDayChange: () => void) => {
  let timer: ReturnType<typeof setTimeout>
  const schedule = () => {
    clearTimeout(timer)
    const midnight = new Date()
    midnight.setHours(24, 0, 0, 0)
    timer = setTimeout(tick, Math.max(100, midnight.getTime() - Date.now()))
  }
  const tick = () => {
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

export const useLocalDay = () =>
  useSyncExternalStore(
    subscribe,
    () => localDate(),
    () => null
  )

const hour = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' })
const day = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' })
const year = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric' })
const dateTime = new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium', timeStyle: 'short' })

const iso = (value: string) => new Date(value).toISOString()

const formats = (today: string | null) => {
  const dateKey = (value: string) => (today ? localDate(new Date(value)) : iso(value).slice(0, 10))
  const time = (value: string) => (today ? hour.format(new Date(value)) : `${iso(value).slice(11, 16)} UTC`)
  const yesterday = today ? new Date(`${today}T12:00:00`) : null
  yesterday?.setDate(yesterday.getDate() - 1)
  const dayLabel = (value: string) => {
    const key = dateKey(value)
    if (!today) {
      return key
    }
    if (key === today) {
      return 'Oggi'
    }
    if (yesterday && key === localDate(yesterday)) {
      return 'Ieri'
    }
    return (key.slice(0, 4) === today.slice(0, 4) ? day : year).format(new Date(value))
  }
  return {
    today,
    dateKey,
    time,
    dayLabel,
    fullDate: (value: string) => (today ? dateTime.format(new Date(value)) : iso(value)),
    shortDate: (value: string) => (dateKey(value) === today ? time(value) : dayLabel(value)),
    dueDay: (date: string) => (today ? dayLabel(`${date}T12:00:00`) : date),
  }
}

export const useDates = () => {
  const today = useLocalDay()
  return useMemo(() => formats(today), [today])
}

export const DayBreak = ({ at, previous }: { at: string; previous?: string }) => {
  const { dateKey, dayLabel } = useDates()
  if (previous && dateKey(previous) === dateKey(at)) {
    return null
  }
  return (
    <div className="flex items-center gap-3 px-5 py-3 sm:px-6">
      <span className="bg-border h-px flex-1" />
      <time className="text-muted-foreground text-[12px] font-medium" dateTime={at}>
        {dayLabel(at)}
      </time>
      <span className="bg-border h-px flex-1" />
    </div>
  )
}
