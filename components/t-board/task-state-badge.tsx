import { TASK_STATE } from '@/lib/tasks/state'
import { stopState } from '@/lib/tasks/stops'
import type { ChatTask } from '@/lib/types'
import { cn } from '@/lib/utils'

type TaskStateBadgeProps = Pick<ChatTask, 'state'> & Partial<Pick<ChatTask, 'stop' | 'waitsForYou'>>

export const TaskStateBadge = ({ state, stop, waitsForYou }: TaskStateBadgeProps) => {
  const { label, tone } = stop ? stopState(stop, waitsForYou) : { label: TASK_STATE[state].name, tone: TASK_STATE[state].tone }
  return (
    <span className={cn('inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] leading-4 font-medium', tone)}>
      <span className={cn('size-1.5 shrink-0 rounded-full bg-current', state === 'claimed' && 'animate-pulse')} aria-hidden />
      <span className="truncate" title={label}>
        {label}
      </span>
    </span>
  )
}
