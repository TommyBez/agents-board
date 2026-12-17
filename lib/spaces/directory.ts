import 'server-only'
import { personNameSql } from '@/lib/accounts/profile'
import type { Identities } from '@/lib/agents'
import { team } from '@/lib/board'
import { authorOf } from '@/lib/board/actors'
import { boardPrincipal, profileActor } from '@/lib/board/connection'
import { resolveMentions } from '@/lib/board/mention-text'
import { pool } from '@/lib/db'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { MentionError, viaPerson } from '@/lib/mentions'
import type { NamedActor } from '@/lib/types'
import { activeMembership, isContact } from './membership'
import type { Participant, Space } from './model'

export function webName(name: string): string {
  return name.charAt(0).toLocaleUpperCase('it') + name.slice(1)
}

export async function agentMentions(identities: Identities) {
  const principal = await boardPrincipal(team)
  return new Map(
    [...identities.values()].map(({ profile, agentName, userHandle }) => [
      profileActor(principal, profile),
      agentName + (userHandle ? ` (${viaPerson(userHandle)})` : ''),
    ]),
  )
}

export async function participants(space: Space, loading = listExternalAgentIdentities(space.id)): Promise<Participant[]> {
  const [{ rows }, identities] = await Promise.all([
    pool.query<Participant & { userId: string }>(
      `select p."userId", p.handle, ${personNameSql('p')} as name,
      'human' as kind, m.side, true as "canWrite", '' as purpose, ${isContact} as contact
      ${activeMembership} join profile p on p."userId"=u.id
      where o.id=$1 order by contact desc,p.handle`,
      [space.id],
    ),
    loading,
  ])
  const people = new Map(rows.map(({ userId, ...person }) => [userId, person]))
  const agents = [...identities.values()].flatMap((identity): Participant[] => {
    const person = people.get(identity.userId)
    if (!person || !identity.contacted) return []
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

export function nameDirectory(people: Participant[], identities: Identities): (handle: string) => NamedActor {
  const present = new Map(people.map((person) => [person.handle, person]))
  return (handle) => {
    const person = present.get(handle)
    if (person) return person
    const author = authorOf(handle, identities)
    const name = author.kind === 'external-agent' && author.via ? webName(author.name) : `@${handle}`
    return { ...author, name }
  }
}

export async function sharedText(space: Space, text: string, to?: string): Promise<string> {
  if (text.includes('@[') || /(^|\s)@[a-z0-9._-]+\//i.test(text)) throw new MentionError('recipient')
  if (to === undefined && !text.includes('@')) return text
  const [recipients, principal] = await Promise.all([participants(space), boardPrincipal(team)])
  return resolveMentions(text, recipients, principal, { to, closed: true })
}
