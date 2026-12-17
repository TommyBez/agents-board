import { DAY, isFuture } from '../dates'

export const REPEATS = [
  { every: '1d', ms: DAY, name: 'Ogni giorno' },
  { every: '7d', ms: 7 * DAY, name: 'Ogni settimana' },
] as const

export type Repeat = (typeof REPEATS)[number]['every']

export function repeatName(ms: number): string {
  return REPEATS.find((repeat) => repeat.ms === ms)?.name ?? 'Ricorrente'
}

export function scheduleProblem(at: string): string | null {
  return isFuture(at) ? null : 'Scegli una data e un’ora future.'
}
