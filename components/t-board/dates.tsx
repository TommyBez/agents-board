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

const hour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const year = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const dateTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' })

const iso = (value: string) => new Date(value).toISOString()

const formats = (today: string | null) => {
  const dateKey = (value: string) => (today === null ? iso(value).slice(0, 10) : localDate(new Date(value)))
  const time = (value: string) => (today === null ? `${iso(value).slice(11, 16)} UTC` : hour.format(new Date(value)))
  const yesterday = today === null ? null : new Date(`${today}T12:00:00`)
  yesterday?.setDate(yesterday.getDate() - 1)
  const dayLabel = (value: string) => {
    const key = dateKey(value)
    if (today === null) {
      return key
    }
    if (key === today) {
      return 'Today'
    }
    if (yesterday && key === localDate(yesterday)) {
      return 'Yesterday'
    }
    return (key.slice(0, 4) === today.slice(0, 4) ? day : year).format(new Date(value))
  }
  return {
    today,
    dateKey,
    time,
    dayLabel,
    fullDate: (value: string) => (today === null ? iso(value) : dateTime.format(new Date(value))),
    shortDate: (value: string) => (dateKey(value) === today ? time(value) : dayLabel(value)),
    dueDay: (date: string) => (today === null ? date : dayLabel(`${date}T12:00:00`)),
  }
}

export const useDates = () => {
  const today = useLocalDay()
  return useMemo(() => formats(today), [today])
}

export const DayBreak = ({ at, previous }: { at: string; previous?: string }) => {
  const { dateKey, dayLabel } = useDates()
  if (previous !== undefined && dateKey(previous) === dateKey(at)) {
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
