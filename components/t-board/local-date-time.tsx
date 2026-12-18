'use client'

import { useDates } from './dates'

export function LocalDateTime({ value }: { value: string }) {
  const { fullDate } = useDates()
  return <time dateTime={value}>{fullDate(value)}</time>
}
