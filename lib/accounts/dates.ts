const zone = { timeZone: 'Europe/Rome' } as const
const formatters = {
  time: new Intl.DateTimeFormat('it-IT', { ...zone, timeStyle: 'short' }),
  short: new Intl.DateTimeFormat('it-IT', { ...zone, dateStyle: 'medium', timeStyle: 'short' }),
  day: new Intl.DateTimeFormat('it-IT', { ...zone, dateStyle: 'long' }),
  dayTime: new Intl.DateTimeFormat('it-IT', { ...zone, dateStyle: 'long', timeStyle: 'short' }),
}

export function formatDate(date: Date | null, style: keyof typeof formatters = 'short'): string {
  return date ? formatters[style].format(date) : '—'
}
