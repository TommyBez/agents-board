// Pure helpers for @mention autocomplete. No server or React imports, so the client and node:test can load it.

export type MentionKind = 'person' | 'agent' | 'external-agent'

/** Someone who can be @mentioned: `handle` is what gets inserted, `name` what is shown. */
export interface MentionCandidate {
  handle: string
  name: string
  kind: MentionKind
  /** Built-in agents: their role, e.g. "Sviluppatore". */
  role?: string
  /** External agents: the handle of the person they act for, shown as "<name> via @<via>". */
  via?: string
}

/** GET /api/people */
export interface PeopleResponse {
  people: MentionCandidate[]
  agents: MentionCandidate[]
}

export const MAX_MENTION_SUGGESTIONS = 8

/** Lowercase without diacritics, so "Inès" matches "ines". */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/**
 * How well a candidate matches what was typed after "@": 0 hides it, higher ranks first.
 * Handle prefix beats a name-word prefix, which beats a substring anywhere.
 */
export function mentionScore(candidate: MentionCandidate, query: string): number {
  const q = foldText(query.trim())
  if (!q) return 1
  const handle = foldText(candidate.handle)
  const name = foldText(candidate.name)
  if (handle === q) return 100
  if (handle.startsWith(q)) return 80
  if (name.startsWith(q)) return 70
  if (name.split(/[\s.'-]+/).some((word) => word.startsWith(q))) return 60
  if (handle.includes(q)) return 40
  if (name.includes(q)) return 30
  return 0
}

/** Candidates for a query, best first; ties keep agents first, then alphabetical by name. */
export function rankMentions(candidates: readonly MentionCandidate[], query: string, limit = MAX_MENTION_SUGGESTIONS): MentionCandidate[] {
  return candidates
    .map((candidate, index) => ({ candidate, index, score: mentionScore(candidate, query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.candidate)
}

/** One list from the API answer: agents first, then people; the viewer and duplicate handles left out. */
export function mentionCandidates(data: PeopleResponse | undefined, viewer: string | null): MentionCandidate[] {
  if (!data) return []
  const seen = new Set<string>(viewer ? [viewer] : [])
  const byName = (a: MentionCandidate, b: MentionCandidate) => a.name.localeCompare(b.name, 'it', { sensitivity: 'base' })
  const result: MentionCandidate[] = []
  for (const candidate of [...[...data.agents].sort(byName), ...[...data.people].sort(byName)]) {
    if (seen.has(candidate.handle)) continue
    seen.add(candidate.handle)
    result.push(candidate)
  }
  return result
}

/** Display name for a person: "First Last" when both are set, else whatever is set, else the handle. */
export function personName(handle: string, firstName: string | null, lastName: string | null): string {
  return [firstName?.trim(), lastName?.trim()].filter(Boolean).join(' ') || handle
}
