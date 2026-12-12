import { localDate } from '@/lib/tasks/fields'

const hour = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' })
const day = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' })
const year = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric' })
const dateTime = new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium', timeStyle: 'short' })

export function dateKey(value: string, local: boolean) {
  const date = new Date(value)
  return local ? localDate(date) : date.toISOString().slice(0, 10)
}

export function time(value: string, local = true) {
  const date = new Date(value)
  return local ? hour.format(date) : date.toISOString().slice(11, 16) + ' UTC'
}
export function fullDate(value: string, local = true) {
  const date = new Date(value)
  return local ? dateTime.format(date) : date.toISOString()
}

export function dayLabel(value: string, local = true) {
  if (!local) return dateKey(value, false)
  const d = new Date(value)
  const now = new Date()
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (localDate(d) === localDate(now)) return 'Oggi'
  if (localDate(d) === localDate(yesterday)) return 'Ieri'
  return (d.getFullYear() === now.getFullYear() ? day : year).format(d)
}

export function shortDate(value: string, local = true) {
  const label = dayLabel(value, local)
  return label === 'Oggi' ? time(value) : label
}

export function tomorrow(hour = 9) {
  const next = new Date()
  next.setDate(next.getDate() + 1)
  next.setHours(hour, 0, 0, 0)
  return next
}

export function localInput(date: Date) {
  return localDate(date) + 'T' + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0')
}

export function snippet(text: string) {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(^|\s)(?:#+\s+|[-*>]\s+)/g, ' ')
    .replace(/[*`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}
