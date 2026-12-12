type MentionKind = 'person' | 'agent' | 'external-agent'

export interface MentionCandidate {
  handle: string
  name: string
  kind: MentionKind
  canWrite?: boolean
  /** Built-in agents: their role, e.g. "Sviluppatore". */
  role?: string
  /** External agents: the handle of the person they act for, shown as "<name> via @<via>". */
  via?: string
}

export interface PeopleResponse {
  people: MentionCandidate[]
  agents: MentionCandidate[]
}

const MAX_MENTION_SUGGESTIONS = 8

function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

type NamedActor = { handle: string; name?: string; via?: string }

function mentionScore(candidate: NamedActor, query: string): number {
  const q = foldText(query.trim())
  if (!q) return 1
  const handle = foldText(candidate.handle)
  const name = foldText(candidate.name ?? candidate.handle)
  if (handle === q) return 100
  if (handle.startsWith(q)) return 80
  if (name.startsWith(q)) return 70
  if (name.split(/[\s.'-]+/).some((word) => word.startsWith(q))) return 60
  if (handle.includes(q)) return 40
  if (name.includes(q)) return 30
  if (candidate.via && foldText(candidate.via).includes(q)) return 20
  return 0
}

export function rankActors<T extends NamedActor>(candidates: readonly T[], query: string, limit = candidates.length): T[] {
  const value = query.trim().replace(/^@/, '')
  if (!value) return candidates.slice(0, limit)
  return candidates
    .map((candidate, index) => ({ candidate, index, score: mentionScore(candidate, value) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.candidate)
}

export function rankMentions(candidates: readonly MentionCandidate[], query: string) {
  return rankActors(candidates, query, MAX_MENTION_SUGGESTIONS)
}

// The trigger menu scores the highlighted item synchronously before React renders the next list.
export function mentionItemScore(item: { label: string; keywords?: readonly string[] }, query: string): number {
  return mentionScore({ handle: item.label, name: item.keywords?.[0] }, query)
}

export function mentionCandidates(data: PeopleResponse | undefined, viewer: string): MentionCandidate[] {
  if (!data) return []
  const seen = new Set([viewer])
  const byName = (a: MentionCandidate, b: MentionCandidate) => a.name.localeCompare(b.name, 'it', { sensitivity: 'base' })
  const result: MentionCandidate[] = []
  for (const candidate of [...[...data.agents].sort(byName), ...[...data.people].sort(byName)]) {
    if (seen.has(candidate.handle)) continue
    seen.add(candidate.handle)
    result.push(candidate)
  }
  return result
}

export function personName(handle: string, firstName: string | null, lastName: string | null): string {
  return [firstName?.trim(), lastName?.trim()].filter(Boolean).join(' ') || handle
}

export function actorLabel(actor: { handle: string; name?: string; via?: string }): string {
  return actor.via ? `${actor.name ?? actor.handle} via @${actor.via}` : `@${actor.handle}`
}

export function unresolvedMentionsNotice(handles: readonly string[] | undefined): string | null {
  const list = [...new Set((handles ?? []).map((handle) => handle.replace(/^@/, '')).filter(Boolean))]
  if (!list.length) return null
  const names = list.map((handle) => `@${handle}`).join(', ')
  return list.length === 1 ? `${names} non corrisponde a nessuno nel canale.` : `${names} non corrispondono a nessuno nel canale.`
}
