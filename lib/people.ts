import 'server-only'
import { DEV_AGENT } from './agents'
import type { Identities } from './agents'
import { team } from './board'
import { authorOf } from './board/actors'
import { boardPrincipal } from './board/connection'
import { resolveMentions } from './board/mention-text'
import { INTERNAL_SCOPE, readableChannel } from './channels/visibility'
import type { ReadableChannel } from './channels/visibility'
import { db } from './db'
import { MentionError } from './mentions'
import type { PeopleResponse } from './mentions'
import { externalIdentities, recipients } from './recipients'
import { INTERNAL } from './spaces/model'
import type { TaskPerson } from './tasks/policy'
import type { WorkspaceActor } from './types'

export const internalAgents = async () => await externalIdentities(db, INTERNAL)

const actorsIn = async (viewer: TaskPerson, channel?: ReadableChannel, loadIdentities = internalAgents) => {
  const { members, people, agents, identities } = await recipients(db, channel, loadIdentities)
  const builtIn: WorkspaceActor[] = viewer.isAdmin && (!members || members.includes(viewer.userId)) ? [DEV_AGENT] : []
  return { people, agents: [...builtIn, ...agents], identities }
}

export const listActors = async (viewer: TaskPerson): Promise<WorkspaceActor[]> => {
  const { people, agents } = await actorsIn(viewer)
  return [...agents, ...people]
}

export const knownAuthors = async (viewer: TaskPerson) => {
  const { people, agents, identities } = await actorsIn(viewer)
  const listed = new Map([...agents, ...people].map(({ handle, name }) => [handle, name]))
  const authorNamed = (handle: string) => {
    const author = authorOf(handle, identities)
    const name = listed.get(handle)
    return { ...author, name: name ?? (author.kind === 'human' ? `@${handle}` : author.name), listed: name !== undefined }
  }
  return { identities, authorNamed }
}

export const listMentionable = async (
  viewer: TaskPerson,
  channel?: ReadableChannel,
  loadIdentities?: () => Promise<Identities>
): Promise<PeopleResponse> => {
  const { people, agents } = await actorsIn(viewer, channel, loadIdentities)
  return { people, agents }
}

export const mentionableIn = async (viewer: TaskPerson, path: string, loadIdentities?: () => Promise<Identities>) => {
  const channel = await readableChannel(db, path, viewer.userId, INTERNAL_SCOPE)
  return channel && (await listMentionable(viewer, channel, loadIdentities))
}

export const withExactMentions = async (
  text: string,
  viewer: TaskPerson,
  path: string,
  { to, identities }: { to?: string; identities?: () => Promise<Identities> } = {}
): Promise<string> => {
  if (to === undefined && !text.includes('@')) {
    return text
  }
  const directory = await mentionableIn(viewer, path, identities)
  if (!directory) {
    throw new MentionError('channel')
  }
  return resolveMentions(text, [...directory.people, ...directory.agents], await boardPrincipal(team), { to })
}
