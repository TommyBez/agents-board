// Admin panels render on the server and hydrate in a browser that can have a different time zone.
const formatter = new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Rome' })

export function formatDate(date: Date | null): string {
  return date ? formatter.format(date) : '—'
}
