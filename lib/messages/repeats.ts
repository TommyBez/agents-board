import { DAY, isFuture } from '../dates'

export const REPEATS = [
  { every: '1d', ms: DAY, name: 'Every day' },
  { every: '7d', ms: 7 * DAY, name: 'Every week' },
] as const

export type Repeat = (typeof REPEATS)[number]['every']

export const repeatName = (ms: number): string => REPEATS.find((repeat) => repeat.ms === ms)?.name ?? 'Recurring'

export const scheduleProblem = (at: string): string | null => (isFuture(at) ? null : 'Choose a future date and time.')
