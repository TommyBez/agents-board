import type { Directory, NamedActor, WorkspaceActor } from './types'

export interface PeopleResponse {
  people: WorkspaceActor[]
  agents: WorkspaceActor[]
}

export const peopleIn = (directory: Directory, channel: string): PeopleResponse =>
  Object.hasOwn(directory.private, channel) ? directory.private[channel] : directory.everyone

export const MAX_MENTION_SUGGESTIONS = 8

const foldText = (text: string): string => text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase()

type Mentionable = Omit<NamedActor, 'kind'>

const mentionScore = (candidate: Mentionable, query: string): number => {
  const q = foldText(query.trim())
  if (!q) {
    return 1
  }
  const handle = foldText(candidate.handle)
  const name = foldText(candidate.name)
  if (handle === q) {
    return 100
  }
  if (handle.startsWith(q)) {
    return 80
  }
  if (name.startsWith(q)) {
    return 70
  }
  if (name.split(/[\s.'-]+/u).some((word) => word.startsWith(q))) {
    return 60
  }
  if (handle.includes(q)) {
    return 40
  }
  if (name.includes(q)) {
    return 30
  }
  if (candidate.via !== undefined && foldText(candidate.via).includes(q)) {
    return 20
  }
  return 0
}

export const rankActors = <T extends Mentionable>(candidates: readonly T[], query: string, limit = candidates.length): T[] => {
  const value = query.trim().replace(/^@/u, '')
  if (!value) {
    return candidates.slice(0, limit)
  }
  return candidates
    .map((candidate, index) => ({ candidate, index, score: mentionScore(candidate, value) }))
    .filter((entry) => entry.score > 0)
    .toSorted((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.candidate)
}

export const mentionItemScore = (item: { label: string; keywords?: readonly string[] }, query: string): number =>
  mentionScore({ handle: item.label, name: item.keywords?.[0] ?? item.label }, query)

const byName = (a: WorkspaceActor, b: WorkspaceActor) => a.name.localeCompare(b.name, 'it', { sensitivity: 'base' })

export const mentionCandidates = (data: PeopleResponse, viewer: string): WorkspaceActor[] => {
  const seen = new Set([viewer])
  const result: WorkspaceActor[] = []
  for (const candidate of [...[...data.agents].toSorted(byName), ...[...data.people].toSorted(byName)]) {
    if (seen.has(candidate.handle)) {
      continue
    }
    seen.add(candidate.handle)
    result.push(candidate)
  }
  return result
}

export class MentionError extends Error {
  readonly reason: 'channel' | 'recipient'

  constructor(reason: 'channel' | 'recipient') {
    super(reason === 'channel' ? 'Channel access was withdrawn' : 'Recipient unavailable in this channel')
    this.name = 'MentionError'
    this.reason = reason
  }
}

export const viaPerson = (handle: string): string => `via @${handle}`

export const nameVia = (actor: Pick<WorkspaceActor, 'name' | 'via'>): string =>
  actor.via === undefined ? actor.name : `${actor.name} ${viaPerson(actor.via)}`

export const actorLabel = (actor: Mentionable): string => (actor.via === undefined ? `@${actor.handle}` : nameVia(actor))

export const unresolvedMentionsNotice = (handles: readonly string[] | undefined): string | null => {
  const list = [...new Set((handles ?? []).map((handle) => handle.replace(/^@/u, '')).filter(Boolean))]
  if (!list.length) {
    return null
  }
  const names = list.map((handle) => `@${handle}`).join(', ')
  return list.length === 1 ? `${names} non corrisponde a nessuno nel canale.` : `${names} non corrispondono a nessuno nel canale.`
}
