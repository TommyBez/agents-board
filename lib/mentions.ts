import type { Directory, NamedActor, WorkspaceActor } from './types'

export interface PeopleResponse {
  people: WorkspaceActor[]
  agents: WorkspaceActor[]
}

export function peopleIn(directory: Directory, channel: string): PeopleResponse {
  return Object.hasOwn(directory.private, channel) ? directory.private[channel] : directory.everyone
}

export const MAX_MENTION_SUGGESTIONS = 8

function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

type Mentionable = Omit<NamedActor, 'kind'>

function mentionScore(candidate: Mentionable, query: string): number {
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
  if (candidate.via && foldText(candidate.via).includes(q)) return 20
  return 0
}

export function rankActors<T extends Mentionable>(candidates: readonly T[], query: string, limit = candidates.length): T[] {
  const value = query.trim().replace(/^@/, '')
  if (!value) return candidates.slice(0, limit)
  return candidates
    .map((candidate, index) => ({ candidate, index, score: mentionScore(candidate, value) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.candidate)
}

export function mentionItemScore(item: { label: string; keywords?: readonly string[] }, query: string): number {
  return mentionScore({ handle: item.label, name: item.keywords?.[0] ?? item.label }, query)
}

export function mentionCandidates(data: PeopleResponse, viewer: string): WorkspaceActor[] {
  const seen = new Set([viewer])
  const byName = (a: WorkspaceActor, b: WorkspaceActor) => a.name.localeCompare(b.name, 'it', { sensitivity: 'base' })
  const result: WorkspaceActor[] = []
  for (const candidate of [...[...data.agents].sort(byName), ...[...data.people].sort(byName)]) {
    if (seen.has(candidate.handle)) continue
    seen.add(candidate.handle)
    result.push(candidate)
  }
  return result
}

export class MentionError extends Error {
  constructor(readonly reason: 'channel' | 'recipient') {
    super(reason === 'channel' ? 'Channel access was withdrawn' : 'Recipient unavailable in this channel')
  }
}

export function viaPerson(handle: string): string {
  return `via @${handle}`
}

export function nameVia(actor: Pick<WorkspaceActor, 'name' | 'via'>): string {
  return actor.via ? `${actor.name} ${viaPerson(actor.via)}` : actor.name
}

export function actorLabel(actor: Mentionable): string {
  return actor.via ? nameVia(actor) : `@${actor.handle}`
}

export function unresolvedMentionsNotice(handles: readonly string[] | undefined): string | null {
  const list = [...new Set((handles ?? []).map((handle) => handle.replace(/^@/, '')).filter(Boolean))]
  if (!list.length) return null
  const names = list.map((handle) => `@${handle}`).join(', ')
  return list.length === 1 ? `${names} non corrisponde a nessuno nel canale.` : `${names} non corrispondono a nessuno nel canale.`
}
