'use client'

import { CalendarDays, ChevronRight, Flag, GitBranch, MessageSquare, UserRound } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { viaPerson } from '@/lib/mentions'
import { snippet } from '@/lib/messages/snippet'
import { overdue } from '@/lib/tasks/overview'
import { needsReview } from '@/lib/tasks/state'
import type { ChatMessage, ChatTask } from '@/lib/types'
import { cn } from '@/lib/utils'
import { ActorAvatar, ActorName, useActor } from './author'
import { useDates } from './dates'
import { useEnvironment } from './environment'
import { useRoute } from './navigation'
import { TASK_ROW } from './row-layout'
import { PRIORITY_NAMES, PRIORITY_TONES } from './task-labels'
import { TaskStateBadge } from './task-state-badge'

export function TaskPerson({ task }: { task: ChatTask }) {
  const person = task.workingBy ?? task.assignee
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
      <ActorAvatar {...person} size="xs" />
      <span className="truncate">
        <ActorName {...person} />
        {person.via && <span className="text-muted-foreground"> {viaPerson(person.via)}</span>}
      </span>
    </span>
  )
}

export function TaskMeta({ task, className }: { task: ChatTask; className?: string }) {
  const { today } = useEnvironment()
  const { dueDay } = useDates()
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground', className)}>
      {task.priority !== 'normal' && (
        <span className={cn('inline-flex items-center gap-1 font-medium', PRIORITY_TONES[task.priority])}>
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
          <time dateTime={task.due}>{dueDay(task.due)}</time>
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
  const { openThread, thread, view, project } = useRoute()
  const info = task.blocked?.reason || task.reason || task.result
  return (
    <button
      type="button"
      className={cn(
        'min-w-0 w-full text-left',
        row
          ? [TASK_ROW, 'hover:bg-muted/70']
          : 'flex flex-col gap-2.5 rounded-xl border bg-card p-3.5 shadow-[0_1px_2px_#30375208] hover:border-primary/35 hover:shadow-[0_3px_8px_#3037520c]',
        thread === task.id && (row ? 'bg-accent/65' : 'border-primary/50 ring-2 ring-primary/10'),
      )}
      onClick={() => openThread(task.id)}
      aria-current={thread === task.id ? 'true' : undefined}
    >
      <div className={cn('flex min-w-0 items-center gap-2', row ? '@2xl:w-24' : 'w-full')}>
        <TaskStateBadge state={task.state} />
        {view !== 'task' && (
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
              needsReview(task.state) ? 'text-destructive' : 'text-muted-foreground',
            )}
          >
            {snippet(info)}
          </p>
        )}
        <div className="mt-1 flex min-w-0 items-center gap-2 text-[12px] text-muted-foreground empty:hidden">
          {row && view !== 'task' && <span className="hidden truncate @2xl:inline">#{task.channel}</span>}
          {!project && task.project && <span className="max-w-full truncate text-primary">{task.project}</span>}
        </div>
      </div>
      <div className={cn('flex min-w-0 flex-wrap items-center justify-between gap-2', !row && 'w-full', row && '@2xl:w-[37%]')}>
        <TaskPerson task={task} />
        <TaskMeta task={task} className="min-w-0 max-w-full justify-end empty:hidden" />
      </div>
    </button>
  )
}

export function TaskChip({ root, task }: { root: ChatMessage; task: NonNullable<ChatMessage['task']> }) {
  const { openThread, thread } = useRoute()
  const assigned = useActor(task.assignee ?? '')
  return (
    <button
      type="button"
      onClick={() => openThread(root.id)}
      aria-current={thread === root.id || undefined}
      className="inline-flex min-w-0 items-center gap-2 rounded-lg border bg-card px-1.5 py-1 text-[13px] font-medium text-secondary-foreground hover:border-primary/40 hover:text-primary"
    >
      <span className="sr-only">Apri task · {snippet(root.text).slice(0, 100)} · </span>
      <TaskStateBadge state={task.state} />
      {assigned && <Avatar {...assigned} size="xs" />}
      <span className="min-w-0 truncate">{task.assignee ? <ActorName handle={task.assignee} /> : 'Da assegnare'}</span>
      {task.project && (
        <span className="hidden max-w-[13em] truncate border-l pl-2 text-[12px] font-normal text-muted-foreground sm:block">
          {task.project}
        </span>
      )}
      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
    </button>
  )
}
