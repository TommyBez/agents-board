export function localDate(date = new Date()): string {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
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

export function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`
}
