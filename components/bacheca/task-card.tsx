'use client'

import { CalendarDays, Flag, GitBranch, MessageSquare, UserRound } from 'lucide-react'
import { PRIORITY_NAMES } from '@/lib/tasks/fields'
import { overdue } from '@/lib/tasks/overview'
import type { ChatTask } from '@/lib/types'
import { cn } from '@/lib/utils'
import { AuthorAvatar, useActor } from './author'
import { dayLabel, snippet } from './format'
import { useWorkspace } from './navigation'
import { TaskStateBadge } from './task-state-badge'

export function TaskPerson({ task }: { task: ChatTask }) {
  const person = task.workingBy ?? task.assignee
  const actor = useActor(person?.handle ?? '')
  if (!person)
    return (
      <span className="subtle inline-flex min-w-0 items-center gap-1.5">
        <span className="grid size-5 place-items-center rounded-full border border-dashed border-input">
          <UserRound size={12} />
        </span>
        Chiunque
      </span>
    )
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px]" title={`@${person.handle}`}>
      <AuthorAvatar {...person} size="xs" />
      <span className="truncate">
        {actor?.name ?? person.name}
        {person.via && <span className="text-muted-foreground"> via @{person.via}</span>}
      </span>
    </span>
  )
}

export function TaskMeta({ task, className }: { task: ChatTask; className?: string }) {
  const { today } = useWorkspace()
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground', className)}>
      {task.priority !== 'normal' && (
        <span
          className={cn(
            'inline-flex items-center gap-1 font-medium',
            task.priority === 'urgent' && 'text-destructive',
            task.priority === 'high' && 'text-amber-700',
          )}
        >
          <Flag size={12} fill="currentColor" />
          {PRIORITY_NAMES[task.priority]}
        </span>
      )}
      {task.due && (
        <span
          className={cn('inline-flex items-center gap-1', today && overdue(task, today) && 'font-medium text-destructive')}
          title={task.due}
        >
          <CalendarDays size={13} />
          <time dateTime={task.due}>{today ? dayLabel(task.due + 'T12:00:00') : task.due}</time>
        </span>
      )}
      {task.needs.length > 0 && (
        <span className="inline-flex items-center gap-1" title="Dipendenze">
          <GitBranch size={13} />
          {task.needs.length}
        </span>
      )}
      {task.replies > 0 && (
        <span className="inline-flex items-center gap-1" title="Risposte">
          <MessageSquare size={13} />
          {task.replies}
        </span>
      )}
    </span>
  )
}

export function TaskCard({ task, row = false }: { task: ChatTask; row?: boolean }) {
  const { openThread, thread, vista, progetto } = useWorkspace()
  const info = task.blocked?.reason || task.reason || task.result
  return (
    <button
      type="button"
      className={cn(
        'flex min-w-0 w-full flex-col gap-2.5 text-left',
        row
          ? 'px-2 py-3.5 hover:bg-muted/70 @2xl:flex-row @2xl:items-center @2xl:gap-4 @2xl:px-3'
          : 'rounded-xl border bg-card p-3.5 shadow-[0_1px_2px_#30375208] hover:border-primary/35 hover:shadow-[0_3px_8px_#3037520c]',
        thread === task.id && (row ? 'bg-accent/65' : 'border-primary/50 ring-2 ring-primary/10'),
      )}
      onClick={() => openThread(task.id)}
      aria-current={thread === task.id ? 'true' : undefined}
    >
      <div className={cn('flex min-w-0 items-center gap-2', row ? '@2xl:w-24' : 'w-full')}>
        <TaskStateBadge state={task.state} />
        {vista !== 'task' && (
          <span className={cn('truncate text-[12px] text-muted-foreground', row && '@2xl:hidden')}>#{task.channel}</span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'text-[14px] leading-[1.45] font-medium wrap-anywhere',
            row ? 'line-clamp-2' : 'line-clamp-4',
            task.state === 'canceled' && 'text-muted-foreground line-through',
          )}
        >
          {snippet(task.text)}
        </p>
        {info && (
          <p
            className={cn(
              'mt-1 text-[13px] leading-[1.4] wrap-anywhere',
              row ? 'line-clamp-1' : 'line-clamp-2',
              task.blocked || task.state === 'failed' ? 'text-destructive' : 'text-muted-foreground',
            )}
          >
            {snippet(info)}
          </p>
        )}
        <div className="mt-1 flex min-w-0 items-center gap-2 text-[12px] text-muted-foreground empty:hidden">
          {row && vista !== 'task' && <span className="hidden truncate @2xl:inline">#{task.channel}</span>}
          {!progetto && task.project && <span className="max-w-full truncate text-primary">{task.project}</span>}
        </div>
      </div>
      <div className={cn('flex min-w-0 flex-wrap items-center justify-between gap-2', !row && 'w-full', row && '@2xl:w-[37%]')}>
        <TaskPerson task={task} />
        <TaskMeta task={task} className="min-w-0 max-w-full justify-end empty:hidden" />
      </div>
    </button>
  )
}
