// Pages render on the server and hydrate in a browser that can have a different time zone; emails have no browser.
const zone = { timeZone: 'Europe/Rome' } as const
const formatters = {
  short: new Intl.DateTimeFormat('it-IT', { ...zone, dateStyle: 'medium', timeStyle: 'short' }),
  day: new Intl.DateTimeFormat('it-IT', { ...zone, dateStyle: 'long' }),
  dayTime: new Intl.DateTimeFormat('it-IT', { ...zone, dateStyle: 'long', timeStyle: 'short' }),
}

export function formatDate(date: Date | null, style: keyof typeof formatters = 'short'): string {
  return date ? formatters[style].format(date) : '—'
}
