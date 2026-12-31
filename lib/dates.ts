const zone = { timeZone: 'Europe/Rome' } as const
const formatters = {
  time: new Intl.DateTimeFormat('en-GB', { ...zone, timeStyle: 'short' }),
  short: new Intl.DateTimeFormat('en-GB', { ...zone, dateStyle: 'medium', timeStyle: 'short' }),
  day: new Intl.DateTimeFormat('en-GB', { ...zone, dateStyle: 'long' }),
  dayTime: new Intl.DateTimeFormat('en-GB', { ...zone, dateStyle: 'long', timeStyle: 'short' }),
}

export const formatDate = (date: Date | null, style: keyof typeof formatters = 'short'): string =>
  date ? formatters[style].format(date) : '—'

export const MINUTE = 60 * 1000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

export const isFuture = (iso: string): boolean => Date.parse(iso) > Date.now()

const UNITS = [
  [DAY, 'one day', 'days'],
  [HOUR, 'one hour', 'hours'],
  [MINUTE, 'one minute', 'minutes'],
] as const

export const durationInWords = (ms: number): string => {
  const [unit, one, many] = UNITS.find(([size]) => ms % size === 0) ?? UNITS[2]
  const count = Math.round(ms / unit)
  return count === 1 ? one : `${count} ${many}`
}
