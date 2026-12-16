import 'server-only'
import { mentionedActors } from '@vercel/board/schemas'
import { normalizeHandle } from '@/lib/accounts/handles'
import { team } from '@/lib/board'
import { boardPrincipal, profileActor } from '@/lib/board/connection'
import { toExactMentions } from '@/lib/board/mention-text'
import { pool } from '@/lib/db'
import { listExternalAgentIdentities, type Identities } from '@/lib/external-agents'
import { MentionError } from '@/lib/mentions'
import { type Participant, type Space } from './model'

export function webName(name: string) {
  return name.charAt(0).toLocaleUpperCase('it') + name.slice(1)
}

export async function agentMentions(identities: Identities) {
  const principal = await boardPrincipal(team)
  return new Map(
    [...identities.values()].map(({ profile, agentName, userHandle }) => [
      profileActor(principal, profile),
      agentName + (userHandle ? ' (via @' + userHandle + ')' : ''),
    ]),
  )
}

export async function participants(space: Space, load = () => listExternalAgentIdentities(space.id)): Promise<Participant[]> {
  const [{ rows: people }, { rows: contacts }, identities] = await Promise.all([
    pool.query<Participant & { id: string }>(
      `select u.id, p.handle, concat(p."firstName",' ',p."lastName") as name,
      'human' as kind, m.side, true as "canWrite", '' as purpose,
      (m.role='owner' or o."clientLeadId" is not distinct from u.id) as contact
      from member m join "user" u on u.id=m."userId" and u."suspendedAt" is null
      join profile p on p."userId"=u.id join organization o on o.id=m."organizationId"
      where m."organizationId"=$1 order by contact desc,p.handle`,
      [space.id],
    ),
    pool.query<{ profile: string; purpose: string; seen: Date }>(
      `select i.profile, c.purpose, i."lastSeenAt" as seen
      from space_connection c join mcp_agent_identity i on i.profile=c.profile and i."clientId"=c."clientId" and i."userId"=c."userId"
      join "oauthConsent" g on g."userId"=c."userId" and g."clientId"=c."clientId" and i."lastSeenAt">=g."updatedAt"
      where c."organizationId"=$1 and c.enabled order by i."agentName"`,
      [space.id],
    ),
    load(),
  ])
  const members = new Map(people.map((person) => [person.id, person]))
  const agents: Participant[] = []
  for (const contact of contacts) {
    const identity = identities.get(contact.profile)
    const person = identity && members.get(identity.userId)
    if (!identity?.active || !person) continue
    agents.push({
      handle: contact.profile,
      name: identity.agentName,
      kind: 'external-agent',
      contact: false,
      side: person.side,
      via: person.handle,
      canWrite: identity.canWrite,
      purpose: contact.purpose,
      seen: contact.seen.toISOString(),
    })
  }
  return [
    ...agents,
    ...people.map(({ handle, name, kind, side, canWrite, purpose, contact }) => ({ handle, name, kind, side, canWrite, purpose, contact })),
  ]
}

export async function sharedText(space: Space, text: string, to?: string) {
  if (text.includes('@[') || /(^|\s)@[a-z0-9._-]+\//i.test(text)) throw new MentionError('recipient')
  if (!to && !text.includes('@')) return text
  const [recipients, principal] = await Promise.all([participants(space), boardPrincipal(team)])
  const actors = new Map(recipients.filter((p) => p.canWrite).map((p) => [p.handle, profileActor(principal, p.handle)]))
  const aliases = new Map<string, string | null>()
  for (const person of recipients) {
    if (!person.via) continue
    const name = person.name.toLowerCase()
    aliases.set(name, aliases.has(name) ? null : (actors.get(person.handle) ?? null))
  }
  const resolved = toExactMentions(text, (name) => {
    const actor = actors.get(name) ?? aliases.get(name)
    if (!actor) throw new MentionError('recipient')
    return actor
  })
  if (!to) return resolved
  const actor = actors.get(normalizeHandle(to))
  if (!actor) throw new MentionError('recipient')
  return mentionedActors(resolved).includes(actor) ? resolved : `@[${actor}] ${resolved}`
}
