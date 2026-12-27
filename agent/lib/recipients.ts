import { and, eq, inArray, isNull } from 'drizzle-orm'

import { normalizeHandle } from '../../lib/accounts/handles'
import { fullName } from '../../lib/accounts/profile'
import { boardPrincipal } from '../../lib/board/connection'
import { resolveMentions } from '../../lib/board/mention-text'
import { audienceLine } from '../../lib/channels/audience'
import { channelMembership } from '../../lib/channels/visibility'
import type { Channel } from '../../lib/channels/visibility'
import { grantedConnection, identityUses } from '../../lib/connections/live'
import type { Database } from '../../lib/db/database'
import { mcpAgentIdentity, profile } from '../../lib/db/schema'
import type { Side } from '../../lib/spaces/identity'
import type { WorkspaceActor } from '../../lib/types'
import { database } from './db'
import type { DevChannel } from './standing'
import type { Workspace } from './workspace'

type Recipient = WorkspaceActor & { side: Side }

export const recipientsIn = async ({ path }: Channel): Promise<Recipient[]> => {
  const db = await database()
  const { side } = channelMembership
  const [people, agents] = await Promise.all([
    db
      .select({ handle: profile.handle, firstName: profile.firstName, lastName: profile.lastName, side })
      .from(channelMembership)
      .innerJoin(profile, eq(profile.userId, channelMembership.userId))
      .where(eq(channelMembership.path, path))
      .orderBy(profile.handle),
    db
      .select({
        handle: mcpAgentIdentity.profile,
        name: mcpAgentIdentity.agentName,
        via: profile.handle,
        canWrite: grantedConnection.canWrite,
        side,
      })
      .from(channelMembership)
      .innerJoin(
        mcpAgentIdentity,
        and(
          eq(mcpAgentIdentity.userId, channelMembership.userId),
          eq(mcpAgentIdentity.organizationId, channelMembership.organizationId),
          isNull(mcpAgentIdentity.deletedAt)
        )
      )
      .innerJoin(grantedConnection, and(grantedConnection.live, identityUses(grantedConnection)))
      .innerJoin(profile, eq(profile.userId, channelMembership.userId))
      .where(eq(channelMembership.path, path))
      .orderBy(mcpAgentIdentity.profile),
  ])
  return [
    ...people.map(({ firstName, lastName, ...person }) => ({ ...person, name: fullName(firstName, lastName), kind: 'human' as const })),
    ...agents.map((agent) => ({ ...agent, kind: 'external-agent' as const })),
  ]
}

export const withReaders = async (db: Database, channels: DevChannel[]): Promise<(DevChannel & { readers: string })[]> => {
  const closed = channels.filter(({ isPrivate }) => isPrivate).map(({ path }) => path)
  const members = await db
    .select({ path: channelMembership.path, firstName: profile.firstName, lastName: profile.lastName })
    .from(channelMembership)
    .innerJoin(profile, eq(profile.userId, channelMembership.userId))
    .where(inArray(channelMembership.path, closed))
  return channels.map((channel) => {
    const inside = members
      .filter(({ path }) => path === channel.path)
      .map(({ firstName, lastName }) => ({ firstName, name: fullName(firstName, lastName) }))
    const space = { id: channel.organizationId, name: channel.spaceName }
    return { ...channel, readers: audienceLine(space, channel.isPrivate ? inside : null) }
  })
}

export const withMentions = async ({ dev }: Pick<Workspace, 'dev'>, channel: Channel, text: string): Promise<string> => {
  if (!text.includes('@')) {
    return text
  }
  const [recipients, principal] = await Promise.all([recipientsIn(channel), boardPrincipal(dev)])
  return resolveMentions(text, recipients, principal)
}

export const assigneeIn = async (channel: Channel, raw: string): Promise<string> => {
  const handle = normalizeHandle(raw)
  const recipients = await recipientsIn(channel)
  const recipient = recipients.find((actor) => actor.handle === handle)
  if (!recipient || recipient.canWrite === false) {
    throw new Error(`@${handle} non può ricevere task in #${channel.name}: scegli tra le persone e gli agenti di board__actors.`)
  }
  return handle
}
