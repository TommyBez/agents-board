const DAY = 24 * 60 * 60 * 1000

/** How the web app repeats a scheduled message: the code Board takes, the interval it returns and the name. */
export const REPEATS = [
  { every: '1d', ms: DAY, name: 'Ogni giorno' },
  { every: '7d', ms: 7 * DAY, name: 'Ogni settimana' },
] as const

export type Repeat = (typeof REPEATS)[number]['every']

export function isRepeat(value: unknown): value is Repeat {
  return REPEATS.some((repeat) => repeat.every === value)
}

/** MCP agents can schedule any interval. */
export function repeatName(ms: number): string {
  return REPEATS.find((repeat) => repeat.ms === ms)?.name ?? 'Ricorrente'
}

/** Why a scheduled send time is refused, or null. */
export function scheduleProblem(at: string): string | null {
  const time = Date.parse(at)
  return Number.isFinite(time) && time > Date.now() ? null : 'Scegli una data e un’ora future.'
}
