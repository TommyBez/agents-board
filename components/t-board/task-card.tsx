import { ChevronRight, Flag, GitBranch, MessageSquare, UserRound } from 'lucide-react'

import { Avatar } from '@/components/ui/avatar'
import { viaPerson } from '@/lib/mentions'
import type { ChatMessage } from '@/lib/messages/queries'
import { snippet } from '@/lib/messages/snippet'
import type { Priority } from '@/lib/tasks/labels'
import { needsReview, TASK_STATE } from '@/lib/tasks/state'
import type { TaskState } from '@/lib/tasks/state'
import type { ChatTask } from '@/lib/types'
import { cn } from '@/lib/utils'

import { TASK_ROW } from './row-layout'
import { TaskDue } from './task-due'
import { ThreadLink } from './thread-link'

export const PRIORITY: Record<Priority, { name: string; tone: string }> = {
  urgent: { name: 'Urgente', tone: 'text-destructive' },
  high: { name: 'Alta', tone: 'text-amber-700' },
  normal: { name: 'Normale', tone: 'text-muted-foreground' },
  low: { name: 'Bassa', tone: 'text-[#7c93c2]' },
}

export const TaskStateBadge = ({ state }: { state: TaskState }) => {
  const { name, tone } = TASK_STATE[state]
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] leading-4 font-medium', tone)}>
      <span className={cn('size-1.5 rounded-full bg-current', state === 'claimed' && 'animate-pulse')} aria-hidden />
      {name}
    </span>
  )
}

export const TaskPerson = ({ task }: { task: ChatTask }) => {
  const person = task.workingBy ?? task.assignee
  if (!person) {
    return (
      <span className="subtle inline-flex min-w-0 items-center gap-1.5">
        <span className="border-input grid size-5 place-items-center rounded-full border border-dashed">
          <UserRound size={12} />
        </span>
        Chiunque
      </span>
    )
  }
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px]" title={`@${person.handle}`}>
      <Avatar {...person} size="xs" />
      <span className="truncate">
        {person.name}
        {person.via !== undefined && <span className="text-muted-foreground"> {viaPerson(person.via)}</span>}
      </span>
    </span>
  )
}

export const TaskMeta = ({ task, className }: { task: ChatTask; className?: string }) => (
  <span className={cn('text-muted-foreground inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]', className)}>
    {task.priority !== 'normal' && (
      <span className={cn('inline-flex items-center gap-1 font-medium', PRIORITY[task.priority].tone)}>
        <Flag size={12} fill="currentColor" />
        {PRIORITY[task.priority].name}
      </span>
    )}
    {task.due && <TaskDue task={task} />}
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

export interface TaskCardProps {
  task: ChatTask
  row?: boolean
  showChannel: boolean
  showProject: boolean
}

export const TaskCard = ({ task, row = false, showChannel, showProject }: TaskCardProps) => {
  const info = task.blocked?.reason ?? task.reason ?? task.result
  return (
    <ThreadLink
      id={task.id}
      className={cn(
        'w-full min-w-0 text-left',
        row
          ? [TASK_ROW, 'hover:bg-muted/70 aria-[current=true]:bg-accent/65']
          : [
              'bg-card flex flex-col gap-2.5 rounded-xl border p-3.5 shadow-[0_1px_2px_#30375208]',
              'hover:border-primary/35 aria-[current=true]:border-primary/50 hover:shadow-[0_3px_8px_#3037520c] aria-[current=true]:ring-2',
              'aria-[current=true]:ring-primary/10',
            ]
      )}
    >
      <div className={cn('flex min-w-0 items-center gap-2', row ? '@2xl:w-24' : 'w-full')}>
        <TaskStateBadge state={task.state} />
        {showChannel && <span className={cn('text-muted-foreground truncate text-[12px]', row && '@2xl:hidden')}>#{task.channel}</span>}
      </div>
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'text-[14px] leading-[1.45] font-medium wrap-anywhere',
            row ? 'line-clamp-2' : 'line-clamp-4',
            task.state === 'canceled' && 'text-muted-foreground line-through'
          )}
        >
          {snippet(task.text)}
        </p>
        {info !== null && (
          <p
            className={cn(
              'mt-1 text-[13px] leading-[1.4] wrap-anywhere',
              row ? 'line-clamp-1' : 'line-clamp-2',
              needsReview(task.state) ? 'text-destructive' : 'text-muted-foreground'
            )}
          >
            {snippet(info)}
          </p>
        )}
        <div className="text-muted-foreground mt-1 flex min-w-0 items-center gap-2 text-[12px] empty:hidden">
          {row && showChannel && <span className="hidden truncate @2xl:inline">#{task.channel}</span>}
          {showProject && task.project && <span className="text-primary max-w-full truncate">{task.project}</span>}
        </div>
      </div>
      <div className={cn('flex min-w-0 flex-wrap items-center justify-between gap-2', row ? '@2xl:w-[37%]' : 'w-full')}>
        <TaskPerson task={task} />
        <TaskMeta task={task} className="max-w-full min-w-0 justify-end empty:hidden" />
      </div>
    </ThreadLink>
  )
}

interface TaskChipProps {
  root: ChatMessage
  task: NonNullable<ChatMessage['task']>
  pages: number
}

export const TaskChip = ({ root, task, pages }: TaskChipProps) => {
  const { assignee } = task
  return (
    <ThreadLink
      id={root.id}
      jump={{ pages }}
      className={cn(
        'bg-card inline-flex min-w-0 items-center gap-2 rounded-lg border px-1.5 py-1 text-[13px] font-medium',
        'text-secondary-foreground hover:border-primary/40 hover:text-primary'
      )}
    >
      <span className="sr-only">Apri task · {snippet(root.text).slice(0, 100)} · </span>
      <TaskStateBadge state={task.state} />
      {assignee?.listed === true && <Avatar {...assignee} size="xs" />}
      <span className="min-w-0 truncate">{assignee ? assignee.name : 'Da assegnare'}</span>
      {task.project && (
        <span className="text-muted-foreground hidden max-w-[13em] truncate border-l pl-2 text-[12px] font-normal sm:block">
          {task.project}
        </span>
      )}
      <ChevronRight className="text-muted-foreground size-3.5 shrink-0" />
    </ThreadLink>
  )
}
