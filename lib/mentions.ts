import type { NamedActor, WorkspaceActor } from './types'

export interface PeopleResponse {
  people: WorkspaceActor[]
  agents: WorkspaceActor[]
}

export const peopleIn = (directory: { everyone: PeopleResponse; private: Record<string, PeopleResponse> }, channel: string) =>
  Object.hasOwn(directory.private, channel) ? directory.private[channel] : directory.everyone

export const MAX_MENTION_SUGGESTIONS = 8

const foldText = (text: string): string => text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase()

type Mentionable = Omit<NamedActor, 'kind'>

const mentionScore = (candidate: Mentionable, query: string): number => {
  const [q, handle, name, via] = [query.trim(), candidate.handle, candidate.name, candidate.via ?? ''].map(foldText)
  const matches: [number, boolean][] = [
    [100, handle === q],
    [80, handle.startsWith(q)],
    [70, name.startsWith(q)],
    [60, name.split(/[\s.'-]+/u).some((word) => word.startsWith(q))],
    [40, handle.includes(q)],
    [30, name.includes(q)],
    [20, via.includes(q)],
  ]
  return matches.find(([, matched]) => matched)?.[0] ?? 0
}

export const rankActors = <T extends Mentionable>(candidates: readonly T[], query: string, limit = candidates.length): T[] =>
  candidates
    .map((candidate) => ({ candidate, score: mentionScore(candidate, query.trim().replace(/^@/u, '')) }))
    .filter(({ score }) => score > 0)
    .toSorted((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ candidate }) => candidate)

export const mentionItemScore = (item: { label: string; keywords?: readonly string[] }, query: string): number =>
  mentionScore({ handle: item.label, name: item.keywords?.[0] ?? item.label }, query)

const byName = (a: WorkspaceActor, b: WorkspaceActor) => a.name.localeCompare(b.name, 'it', { sensitivity: 'base' })

export const mentionCandidates = ({ agents, people }: PeopleResponse, viewer: string): WorkspaceActor[] => {
  const actors = [...agents.toSorted(byName), ...people.toSorted(byName)]
  return actors.filter(({ handle }, i) => handle !== viewer && actors.findIndex((actor) => actor.handle === handle) === i)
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

export const unresolvedMentionsNotice = (handles: readonly string[] = []): string | null => {
  const list = [...new Set(handles.map((handle) => handle.replace(/^@/u, '')).filter(Boolean))]
  if (!list.length) {
    return null
  }
  const names = list.map((handle) => `@${handle}`).join(', ')
  return list.length === 1 ? `${names} non corrisponde a nessuno nel canale.` : `${names} non corrispondono a nessuno nel canale.`
}
