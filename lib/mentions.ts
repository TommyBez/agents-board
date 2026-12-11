type MentionKind = 'person' | 'agent' | 'external-agent'

export interface MentionCandidate {
  handle: string
  name: string
  kind: MentionKind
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

function mentionScore(candidate: MentionCandidate, query: string): number {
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

export function rankMentions(candidates: readonly MentionCandidate[], query: string): MentionCandidate[] {
  return candidates
    .map((candidate, index) => ({ candidate, index, score: mentionScore(candidate, query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, MAX_MENTION_SUGGESTIONS)
    .map((entry) => entry.candidate)
}

// The trigger menu scores the highlighted item synchronously before React renders the next list.
export function mentionItemScore(item: { label: string; keywords?: readonly string[] }, query: string): number {
  return mentionScore({ handle: item.label, name: item.keywords?.[0] ?? item.label, kind: 'person' }, query)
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
  return list.length === 1
    ? `Inviato, ma ${names} non corrisponde a nessuno: resta testo e non riceve notifiche.`
    : `Inviato, ma ${names} non corrispondono a nessuno: restano testo e non ricevono notifiche.`
}
