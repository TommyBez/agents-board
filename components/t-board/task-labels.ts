import type { Priority } from '@/lib/tasks/labels'

export const PRIORITY_NAMES: Record<Priority, string> = { urgent: 'Urgente', high: 'Alta', normal: 'Normale', low: 'Bassa' }

export const PRIORITY_TONES: Record<Priority, string> = {
  urgent: 'text-destructive',
  high: 'text-amber-700',
  normal: 'text-muted-foreground',
  low: 'text-[#7c93c2]',
}
