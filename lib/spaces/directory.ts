import 'server-only'
import { and, desc, eq, inArray } from 'drizzle-orm'

import { isMentionableHandle } from '@/lib/accounts/handles'
import { personName } from '@/lib/accounts/membership'
import { INTERNAL_AGENTS } from '@/lib/agents'
import type { Identities } from '@/lib/agents'
import { team } from '@/lib/board'
import { externalAuthor } from '@/lib/board/actors'
import { boardPrincipal } from '@/lib/board/connection'
import { resolveMentions } from '@/lib/board/mention-text'
import { memberIds } from '@/lib/channels/members'
import type { Channel } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { profile } from '@/lib/db/schema'
import { listExternalAgentIdentities } from '@/lib/external-agents'

import { activeMembership } from './membership'
import type { Participant, Space } from './model'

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
      firstName: profile.firstName,
      side: activeMembership.side,
      contact: activeMembership.contact,
      manager: activeMembership.manager,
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
    members.map(({ userId, handle, name, firstName, side, contact, manager }): [string, Participant] => [
      userId,
      { handle, name, firstName, kind: 'human', side, canWrite: true, purpose: '', contact, manager },
    ])
  )
  const builtIn = INTERNAL_AGENTS.filter(({ handle }) => agents?.has(handle) === true).map((agent): Participant => ({
    ...agent,
    firstName: agent.name,
    side: 'team',
    canWrite: true,
    purpose: '',
    contact: false,
    manager: false,
  }))
  const external = [...known.values()].flatMap((identity): Participant[] => {
    const person = people.get(identity.userId)
    if (!person || !identity.active) {
      return []
    }
    const author = externalAuthor(identity)
    return [
      {
        ...author,
        firstName: author.name,
        contact: false,
        manager: false,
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
