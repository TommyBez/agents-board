import { cn } from '@/lib/utils'
import type { TaskState } from '@/lib/tasks/policy'

const states = {
  ready: ['Da fare', 'bg-[#eef0f6] text-[#535e77]'],
  waiting: ['In attesa', 'bg-[#fff3d8] text-[#8d5705]'],
  blocked: ['Bloccato', 'bg-[#ffebe9] text-[#ae3732]'],
  claimed: ['In corso', 'bg-accent text-primary'],
  completed: ['Fatto', 'bg-[#dbf5e9] text-[#126948]'],
  failed: ['Fallito', 'bg-[#ffebe9] text-destructive'],
  canceled: ['Annullato', 'bg-muted text-muted-foreground line-through'],
} satisfies Record<TaskState, [string, string]>

export function TaskStateBadge({ state, className }: { state: TaskState; className?: string }) {
  const [label, tone] = states[state]
  return (
    <span
      className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] leading-4 font-medium', tone, className)}
    >
      <span className={cn('size-1.5 rounded-full bg-current', state === 'claimed' && 'animate-pulse')} aria-hidden />
      {label}
    </span>
  )
}
