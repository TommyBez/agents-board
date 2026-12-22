import { and, eq, exists, isNull } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'

import { normalizeHandle } from '../../lib/accounts/handles'
import { fullName } from '../../lib/accounts/profile'
import { activeAccount } from '../../lib/accounts/status'
import { boardPrincipal } from '../../lib/board/connection'
import { resolveMentions } from '../../lib/board/mention-text'
import type { ReadableChannel } from '../../lib/channels/visibility'
import { grantedConnection, identityUses } from '../../lib/connections/live'
import type { Database } from '../../lib/db/database'
import { channelMember, mcpAgentIdentity, member, profile, user } from '../../lib/db/schema'
import { INTERNAL } from '../../lib/spaces/identity'
import type { WorkspaceActor } from '../../lib/types'
import { database } from './db'
import type { Workspace } from './workspace'

const mayEnter = (db: Database, channel: ReadableChannel | null, userId: AnyPgColumn) =>
  channel?.isPrivate === true
    ? exists(
        db
          .select({ userId: channelMember.userId })
          .from(channelMember)
          .where(and(eq(channelMember.path, channel.path), eq(channelMember.userId, userId)))
      )
    : undefined

export const recipientsIn = async (channel: ReadableChannel | null): Promise<WorkspaceActor[]> => {
  const db = await database()
  const [people, agents] = await Promise.all([
    db
      .select({ handle: profile.handle, firstName: profile.firstName, lastName: profile.lastName })
      .from(profile)
      .innerJoin(user, eq(user.id, profile.userId))
      .innerJoin(member, and(eq(member.userId, user.id), eq(member.organizationId, INTERNAL)))
      .where(and(activeAccount, mayEnter(db, channel, profile.userId)))
      .orderBy(profile.handle),
    db
      .select({
        handle: mcpAgentIdentity.profile,
        name: mcpAgentIdentity.agentName,
        via: profile.handle,
        canWrite: grantedConnection.canWrite,
      })
      .from(mcpAgentIdentity)
      .innerJoin(grantedConnection, and(grantedConnection.live, identityUses(grantedConnection)))
      .innerJoin(profile, eq(profile.userId, mcpAgentIdentity.userId))
      .where(
        and(
          eq(mcpAgentIdentity.organizationId, INTERNAL),
          isNull(mcpAgentIdentity.deletedAt),
          mayEnter(db, channel, mcpAgentIdentity.userId)
        )
      )
      .orderBy(mcpAgentIdentity.profile),
  ])
  return [
    ...people.map(({ handle, firstName, lastName }) => ({ handle, name: fullName(firstName, lastName), kind: 'human' as const })),
    ...agents.map((agent) => ({ ...agent, kind: 'external-agent' as const })),
  ]
}

export const withMentions = async ({ dev }: Workspace, channel: ReadableChannel, text: string): Promise<string> => {
  if (!text.includes('@')) {
    return text
  }
  const [recipients, principal] = await Promise.all([recipientsIn(channel), boardPrincipal(dev)])
  return resolveMentions(text, recipients, principal)
}

export const assigneeIn = async (channel: ReadableChannel, raw: string): Promise<string> => {
  const handle = normalizeHandle(raw)
  const recipients = await recipientsIn(channel)
  const recipient = recipients.find((actor) => actor.handle === handle)
  if (!recipient || recipient.canWrite === false) {
    throw new Error(`@${handle} non può ricevere task in #${channel.path}: scegli tra le persone e gli agenti di board__actors.`)
  }
  return handle
}
