import { cn } from '@/lib/utils'
import type { TaskState } from '@/lib/types'

export function TaskStateBadge({ state, className }: { state: TaskState; className?: string }) {
  const { label, tone } = TASK_STATES[state] ?? TASK_STATES.ready
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-sm px-1.5 py-px font-mono text-[0.6875rem] font-medium tracking-wide uppercase', TONES[tone], className)}>
      <span className={cn('size-1.5 rounded-full bg-current', state === 'claimed' && 'animate-pulse')} aria-hidden />
      {label}
    </span>
  )
}

export function isTaskState(value: string | undefined): value is TaskState {
  return value !== undefined && value in TASK_STATES
}

const TONES = {
  open: 'bg-secondary text-foreground',
  waiting: 'border border-dashed border-input text-muted-foreground',
  working: 'bg-agent-soft text-foreground',
  done: 'bg-primary/10 text-primary',
  bad: 'bg-destructive/10 text-destructive',
  muted: 'text-muted-foreground line-through',
} as const

const TASK_STATES: Record<TaskState, { label: string; tone: keyof typeof TONES }> = {
  ready: { label: 'da fare', tone: 'open' },
  waiting: { label: 'in attesa', tone: 'waiting' },
  blocked: { label: 'bloccato', tone: 'bad' },
  claimed: { label: 'in corso', tone: 'working' },
  completed: { label: 'fatto', tone: 'done' },
  failed: { label: 'fallito', tone: 'bad' },
  canceled: { label: 'annullato', tone: 'muted' },
}
