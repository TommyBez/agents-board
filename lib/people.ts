import 'server-only'
import { isMentionableHandle } from './accounts/handles'
import { agentsFor } from './agents'
import type { Identities } from './agents'
import { team } from './board'
import { authorOf, externalAuthor } from './board/actors'
import { boardPrincipal } from './board/connection'
import { resolveMentions } from './board/mention-text'
import { INTERNAL_SCOPE, readableChannel } from './channels/visibility'
import type { ReadableChannel } from './channels/visibility'
import { db } from './db'
import { listExternalAgentIdentities } from './external-agents'
import { MentionError } from './mentions'
import type { PeopleResponse } from './mentions'
import { recipients } from './recipients'
import { INTERNAL } from './spaces/identity'
import type { ChatAuthor, WorkspaceActor } from './types'

export interface Viewer {
  userId: string
  isAdmin: boolean
}

export const internalAgents = async () => await listExternalAgentIdentities(INTERNAL)

const actorsIn = async (viewer: Viewer, channel?: ReadableChannel, loadIdentities = internalAgents) => {
  const { members, people, agents, identities } = await recipients(db, channel, loadIdentities)
  const builtIn = !members || members.includes(viewer.userId) ? agentsFor(viewer) : []
  const external = agents.map((identity) => ({ ...externalAuthor(identity), canWrite: identity.canWrite }))
  return { people, agents: [...builtIn, ...external], identities }
}

export const listActors = async (viewer: Viewer): Promise<WorkspaceActor[]> => {
  const { people, agents } = await actorsIn(viewer)
  return [...agents, ...people]
}

export const knownAuthors = async (viewer: Viewer) => {
  const { people, agents, identities } = await actorsIn(viewer)
  const listed = new Map([...agents, ...people].map(({ handle, name }) => [handle, name]))
  const authorNamed = (handle: string): ChatAuthor => {
    const author = authorOf(handle, identities)
    const name = listed.get(handle)
    return { ...author, name: name ?? (author.kind === 'human' ? `@${handle}` : author.name), listed: name !== undefined }
  }
  return { identities, authorNamed }
}

export const listMentionable = async (
  viewer: Viewer,
  channel?: ReadableChannel,
  loadIdentities?: () => Promise<Identities>
): Promise<PeopleResponse> => {
  const { people, agents } = await actorsIn(viewer, channel, loadIdentities)
  return { people, agents: agents.filter((agent) => isMentionableHandle(agent.handle)) }
}

export const withExactMentions = async (
  text: string,
  viewer: Viewer,
  path: string,
  { to, identities = internalAgents }: { to?: string; identities?: () => Promise<Identities> } = {}
): Promise<string> => {
  if (to === undefined && !text.includes('@')) {
    return text
  }
  const channel = await readableChannel(db, path, viewer.userId, INTERNAL_SCOPE)
  if (!channel) {
    throw new MentionError('channel')
  }
  const [{ people, agents }, principal] = await Promise.all([listMentionable(viewer, channel, identities), boardPrincipal(team)])
  return resolveMentions(text, [...people, ...agents], principal, { to })
}
