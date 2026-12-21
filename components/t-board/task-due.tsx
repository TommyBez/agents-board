'use client'

import { CalendarDays } from 'lucide-react'

import { overdue } from '@/lib/tasks/overview'
import type { ChatTask } from '@/lib/types'
import { cn } from '@/lib/utils'

import { useDates } from './dates'

export const TaskDue = ({ task, due }: { task: ChatTask; due: string }) => {
  const { today, dueDay } = useDates()
  return (
    <span
      className={cn('inline-flex items-center gap-1', today !== null && overdue(task, today) && 'text-destructive font-medium')}
      title={due}
    >
      <CalendarDays size={13} />
      <time dateTime={due}>{dueDay(due)}</time>
    </span>
  )
}
