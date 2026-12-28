import { ChevronRight, Flag, GitBranch, MessageSquare, UserRound } from 'lucide-react'

import { Avatar } from '@/components/ui/avatar'
import { viaPerson } from '@/lib/mentions'
import { snippet } from '@/lib/messages/snippet'
import { threadIn } from '@/lib/spaces/routes'
import { withoutExpectedResult } from '@/lib/tasks/expected-result'
import type { ChatMessage, ChatTask } from '@/lib/types'
import { cn } from '@/lib/utils'

import { TASK_ROW } from './row-layout'
import { TaskDue } from './task-due'
import { PRIORITY_NAMES, PRIORITY_TONES } from './task-labels'
import { TaskStateBadge } from './task-state-badge'
import { ThreadLink } from './thread-link'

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
      <span className={cn('inline-flex items-center gap-1 font-medium', PRIORITY_TONES[task.priority])}>
        <Flag size={12} fill="currentColor" />
        {PRIORITY_NAMES[task.priority]}
      </span>
    )}
    {task.due && <TaskDue task={task} due={task.due} />}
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

interface TaskCardProps {
  task: ChatTask
  base: string
  row?: boolean
  showChannel?: boolean
  showProject?: boolean
}

const TaskCardText = ({ task, row, showChannel, showProject }: Required<Omit<TaskCardProps, 'base'>>) => {
  const question = task.stop?.kind === 'edited' ? null : task.blocked?.reason
  const info = question ?? task.reason ?? task.result
  return (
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
            task.state === 'failed' ? 'text-destructive' : 'text-muted-foreground'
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
  )
}

export const TaskCard = ({ task, base, row = false, showChannel = true, showProject = true }: TaskCardProps) => (
  <ThreadLink
    id={task.id}
    href={threadIn(base, task.id)}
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
    <div className={cn('flex min-w-0 items-center gap-2', row ? '@2xl:w-44' : 'w-full')}>
      <TaskStateBadge {...task} />
      {showChannel && <span className={cn('text-muted-foreground truncate text-[12px]', row && '@2xl:hidden')}>#{task.channel}</span>}
    </div>
    <TaskCardText task={task} row={row} showChannel={showChannel} showProject={showProject} />
    <div className={cn('flex min-w-0 flex-wrap items-center justify-between gap-2', !row && 'w-full', row && '@2xl:w-[37%]')}>
      <TaskPerson task={task} />
      <TaskMeta task={task} className="max-w-full min-w-0 justify-end empty:hidden" />
    </div>
  </ThreadLink>
)

interface TaskChipProps {
  root: ChatMessage
  task: NonNullable<ChatMessage['task']>
  href: string
}

export const TaskChip = ({ root, task, href }: TaskChipProps) => {
  const { assignee } = task
  return (
    <ThreadLink
      id={root.id}
      href={href}
      className={cn(
        'bg-card inline-flex min-w-0 items-center gap-2 rounded-lg border px-1.5 py-1 text-[13px] font-medium',
        'text-secondary-foreground hover:border-primary/40 hover:text-primary'
      )}
    >
      <span className="sr-only">Apri task · {snippet(withoutExpectedResult(root.text)).slice(0, 100)} · </span>
      <TaskStateBadge {...task} />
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
