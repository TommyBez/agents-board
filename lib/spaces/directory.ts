import 'server-only'
import { and, desc, eq, inArray } from 'drizzle-orm'

import { isMentionableHandle } from '@/lib/accounts/handles'
import { personName } from '@/lib/accounts/membership'
import { BUILT_IN_AGENTS } from '@/lib/agents'
import type { Identities } from '@/lib/agents'
import { team } from '@/lib/board'
import { authorOf, externalAuthor } from '@/lib/board/actors'
import { boardPrincipal, profileActor } from '@/lib/board/connection'
import { resolveMentions } from '@/lib/board/mention-text'
import { memberIds } from '@/lib/channels/members'
import type { Channel } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { profile } from '@/lib/db/schema'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { viaPerson } from '@/lib/mentions'
import type { NamedActor } from '@/lib/types'

import { activeMembership } from './membership'
import type { Participant, Space } from './model'

export const agentMentions = async (identities: Identities) => {
  const principal = await boardPrincipal(team)
  return new Map(
    [...identities.values()].map(({ profile: handle, agentName, userHandle }) => [
      profileActor(principal, handle),
      agentName + (userHandle === null ? '' : ` (${viaPerson(userHandle)})`),
    ])
  )
}

interface Presence {
  channel?: Pick<Channel, 'path' | 'isPrivate'>
  agents?: ReadonlySet<string>
  identities?: () => Promise<Identities>
}

const membersIn = async (spaceId: string, channel: Presence['channel']) => {
  const inside = channel?.isPrivate === true ? await memberIds(channel.path) : undefined
  return await db
    .select({
      userId: profile.userId,
      handle: profile.handle,
      name: personName,
      side: activeMembership.side,
      contact: activeMembership.contact,
    })
    .from(activeMembership)
    .innerJoin(profile, eq(profile.userId, activeMembership.userId))
    .where(and(eq(activeMembership.id, spaceId), inside && inArray(profile.userId, [...inside])))
    .orderBy(desc(activeMembership.contact), profile.handle)
}

export const participants = async (
  { id }: Pick<Space, 'id'>,
  { channel, agents, identities = async () => await listExternalAgentIdentities(id) }: Presence = {}
): Promise<Participant[]> => {
  const [members, known] = await Promise.all([membersIn(id, channel), identities()])
  const people = new Map(
    members.map(({ userId, handle, name, side, contact }): [string, Participant] => [
      userId,
      { handle, name, kind: 'human', side, canWrite: true, purpose: '', contact },
    ])
  )
  const builtIn = BUILT_IN_AGENTS.filter(({ handle }) => agents?.has(handle) === true).map((agent): Participant => ({
    ...agent,
    side: 'team',
    canWrite: true,
    purpose: '',
    contact: false,
  }))
  const external = [...known.values()].flatMap((identity): Participant[] => {
    const person = people.get(identity.userId)
    if (!person || !identity.active) {
      return []
    }
    return [
      {
        ...externalAuthor(identity),
        contact: false,
        side: person.side,
        canWrite: identity.canWrite,
        purpose: identity.purpose,
        seen: identity.lastSeenAt.toISOString(),
      },
    ]
  })
  return [...builtIn, ...external, ...people.values()]
}

export const mentionable = async (
  space: Pick<Space, 'id'>,
  presence?: Presence
): Promise<{ people: Participant[]; agents: Participant[] }> => {
  const present = await participants(space, presence)
  return {
    people: present.filter(({ kind }) => kind === 'human'),
    agents: present.filter(({ kind, handle }) => kind !== 'human' && isMentionableHandle(handle)),
  }
}

export const withExactMentions = async (
  text: string,
  space: Pick<Space, 'id'>,
  channel: Channel,
  { to, ...presence }: Omit<Presence, 'channel'> & { to?: string } = {}
): Promise<string> => {
  if (to === undefined && !text.includes('@')) {
    return text
  }
  const [{ people, agents }, principal] = await Promise.all([mentionable(space, { ...presence, channel }), boardPrincipal(team)])
  return resolveMentions(text, [...people, ...agents], principal, { to })
}

export const nameDirectory = (people: Participant[], identities: Identities): ((handle: string) => NamedActor) => {
  const present = new Map(people.map((person) => [person.handle, person]))
  return (handle) => {
    const person = present.get(handle)
    if (person) {
      return person
    }
    const author = authorOf(handle, identities)
    return { ...author, name: author.kind === 'external-agent' && author.via !== undefined ? author.name : `@${handle}` }
  }
}
