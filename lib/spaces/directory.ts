import 'server-only'
import { desc, eq } from 'drizzle-orm'

import { personName } from '@/lib/accounts/membership'
import type { Identities } from '@/lib/agents'
import { team } from '@/lib/board'
import { authorOf } from '@/lib/board/actors'
import { boardPrincipal, profileActor } from '@/lib/board/connection'
import { resolveMentions } from '@/lib/board/mention-text'
import { db } from '@/lib/db'
import { profile } from '@/lib/db/schema'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { MentionError, viaPerson } from '@/lib/mentions'
import type { NamedActor } from '@/lib/types'

import { activeMembership } from './membership'
import type { Participant, Space } from './model'

export const webName = (name: string): string => name.charAt(0).toLocaleUpperCase('it') + name.slice(1)

export const agentMentions = async (identities: Identities) => {
  const principal = await boardPrincipal(team)
  return new Map(
    [...identities.values()].map(({ profile: handle, agentName, userHandle }) => [
      profileActor(principal, handle),
      agentName + (userHandle === null ? '' : ` (${viaPerson(userHandle)})`),
    ])
  )
}

export const participants = async (space: Pick<Space, 'id'>, loading = listExternalAgentIdentities(space.id)): Promise<Participant[]> => {
  const [members, identities] = await Promise.all([
    db
      .select({
        userId: profile.userId,
        handle: profile.handle,
        name: personName,
        side: activeMembership.side,
        contact: activeMembership.contact,
      })
      .from(activeMembership)
      .innerJoin(profile, eq(profile.userId, activeMembership.userId))
      .where(eq(activeMembership.id, space.id))
      .orderBy(desc(activeMembership.contact), profile.handle),
    loading,
  ])
  const people = new Map(
    members.map(({ userId, handle, name, side, contact }): [string, Participant] => [
      userId,
      { handle, name, kind: 'human', side, canWrite: true, purpose: '', contact },
    ])
  )
  const agents = [...identities.values()].flatMap((identity): Participant[] => {
    const person = people.get(identity.userId)
    if (!person || !identity.contacted) {
      return []
    }
    return [
      {
        handle: identity.profile,
        name: webName(identity.agentName),
        kind: 'external-agent',
        contact: false,
        side: person.side,
        via: person.handle,
        canWrite: identity.canWrite,
        purpose: identity.purpose,
        seen: identity.lastSeenAt.toISOString(),
      },
    ]
  })
  return [...agents, ...people.values()]
}

export const nameDirectory = (people: Participant[], identities: Identities): ((handle: string) => NamedActor) => {
  const present = new Map(people.map((person) => [person.handle, person]))
  return (handle) => {
    const person = present.get(handle)
    if (person) {
      return person
    }
    const author = authorOf(handle, identities)
    const name = author.kind === 'external-agent' && author.via !== undefined ? webName(author.name) : `@${handle}`
    return { ...author, name }
  }
}

export const sharedText = async (space: Space, text: string, to?: string): Promise<string> => {
  if (text.includes('@[') || /(?:^|\s)@[A-Za-z0-9._-]+\//u.test(text)) {
    throw new MentionError('recipient')
  }
  if (to === undefined && !text.includes('@')) {
    return text
  }
  const [recipients, principal] = await Promise.all([participants(space), boardPrincipal(team)])
  return resolveMentions(text, recipients, principal, { to, closed: true })
}
