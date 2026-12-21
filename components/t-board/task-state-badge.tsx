import { TASK_STATE } from '@/lib/tasks/state'
import type { TaskState } from '@/lib/tasks/state'
import { cn } from '@/lib/utils'

export const TaskStateBadge = ({ state }: { state: TaskState }) => {
  const { name: label, tone } = TASK_STATE[state]
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] leading-4 font-medium', tone)}>
      <span className={cn('size-1.5 rounded-full bg-current', state === 'claimed' && 'animate-pulse')} aria-hidden />
      {label}
    </span>
  )
}
