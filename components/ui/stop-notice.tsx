import type { ReactNode } from 'react'

import { stopState } from '@/lib/tasks/stops'
import type { Stop } from '@/lib/tasks/stops'
import { cn } from '@/lib/utils'

const EDITED = 'The author changed the text after the message became a task. Read it again before restarting it.'

interface StopNoticeProps {
  stop: Stop | null
  question?: string
  children?: ReactNode
}

export const StopNotice = ({ stop, question, children }: StopNoticeProps) => {
  if (stop?.kind !== 'question' && stop?.kind !== 'edited') {
    return null
  }
  const { label, tone } = stopState(stop)
  return (
    <div className={cn('rounded-lg p-3 text-sm', tone)}>
      <p className="text-[12px] font-semibold">{label}</p>
      <p className="mt-1 wrap-anywhere whitespace-pre-wrap">{stop.kind === 'edited' ? EDITED : question}</p>
      {children}
    </div>
  )
}
