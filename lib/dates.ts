const inRome = (style: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', ...style })
const formatters = {
  time: inRome({ timeStyle: 'short' }),
  short: inRome({ dateStyle: 'medium', timeStyle: 'short' }),
  day: inRome({ dateStyle: 'long' }),
  dayTime: inRome({ dateStyle: 'long', timeStyle: 'short' }),
}

export const formatDate = (date: Date | string | null, style: keyof typeof formatters = 'short'): string =>
  date === null ? '—' : formatters[style].format(new Date(date))

export const MINUTE = 60 * 1000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

export const isFuture = (iso: string): boolean => Date.parse(iso) > Date.now()

const UNITS = [
  [DAY, 'un giorno', 'giorni'],
  [HOUR, 'un’ora', 'ore'],
  [MINUTE, 'un minuto', 'minuti'],
] as const

export const durationInItalian = (ms: number): string => {
  const [unit, one, many] = UNITS.find(([size]) => ms % size === 0) ?? UNITS[2]
  const count = Math.round(ms / unit)
  return count === 1 ? one : `${count} ${many}`
}
