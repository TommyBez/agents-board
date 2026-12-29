import 'server-only'
import { and, eq, getTableColumns, inArray, max, ne, or, sql } from 'drizzle-orm'

import { personName, suspended } from '@/lib/accounts/membership'
import { INTERNAL_AGENTS } from '@/lib/agents'
import { auth } from '@/lib/auth'
import { team } from '@/lib/board'
import { HOME_CHANNEL, homePath } from '@/lib/channels/policy'
import { connectionClient, connectionConsent, contacted, grantsWrite, usableConsent } from '@/lib/connections/live'
import type { GrantHolder } from '@/lib/connections/revoke'
import { db } from '@/lib/db'
import type { Tx } from '@/lib/db'
import {
  channelMember,
  mcpAgentIdentity,
  mcpEventSubscription,
  member,
  oauthClient,
  oauthConsent,
  organization,
  profile,
  spaceAgent,
  spaceChannel,
  spaceConnection,
  user,
} from '@/lib/db/schema'
import type { SessionMember } from '@/lib/session'
import { closeDecisions } from '@/lib/tasks/decisions'

import { managedSpace } from './access'
import { openWork, settleDeparture, silenceAgents, silenceSpace } from './departure'
import type { ChannelWork } from './departure'
import { isShared, newSharedPath } from './identity'
import { cancelInvitations } from './invitations'
import { MAX_SPACE_NAME, MAX_SPACE_PURPOSE } from './limits'
import { isContact } from './membership'
import { SpaceError } from './model'
import type { Space, SpaceStatus } from './model'

const missing = 'Spazio non disponibile.'

export const createSpace = async (viewer: Pick<SessionMember, 'userId' | 'isAdmin'>, name: string, purpose: string) => {
  if (!viewer.isAdmin) {
    throw new SpaceError(missing)
  }
  if (!name.trim() || name.length > MAX_SPACE_NAME || !purpose.trim() || purpose.length > MAX_SPACE_PURPOSE) {
    throw new SpaceError('Indica il nome del cliente e lo scopo della collaborazione.')
  }
  const slug = newSharedPath()
  const space = await auth.api.createOrganization({
    body: { name: name.trim(), slug, userId: viewer.userId, keepCurrentActiveOrganization: true },
  })
  await db.transaction(async (tx) => {
    await tx.update(organization).set({ purpose: purpose.trim() }).where(eq(organization.id, space.id))
    await tx.insert(spaceChannel).values({ path: homePath(slug), organizationId: space.id, name: HOME_CHANNEL })
    await tx.insert(spaceAgent).values(INTERNAL_AGENTS.map(({ handle }) => ({ organizationId: space.id, agent: handle })))
  })
  return slug
}

const lockSpace = async (tx: Tx, userId: string, path: string) => {
  const spaces = await tx
    .select({ id: organization.id, status: organization.status, lead: organization.clientLeadId })
    .from(organization)
    .innerJoin(member, eq(member.organizationId, organization.id))
    .where(and(eq(organization.slug, path), eq(member.userId, userId), eq(member.role, 'owner')))
    .for('update')
  const space = spaces.at(0)
  if (!space) {
    throw new SpaceError(missing)
  }
  return space
}

const withdraw = async (tx: Tx, spaceId: string, spacePath: string, userId?: string, clientId?: string): Promise<GrantHolder[]> => {
  const conditions = and(
    eq(spaceConnection.organizationId, spaceId),
    userId === undefined ? undefined : eq(spaceConnection.userId, userId),
    clientId === undefined ? undefined : eq(spaceConnection.clientId, clientId)
  )
  const affected = await tx
    .update(spaceConnection)
    .set({ enabled: false })
    .where(conditions)
    .returning({ userId: spaceConnection.userId, clientId: spaceConnection.clientId })
  if (affected.length > 0) {
    const consents = tx
      .select({ id: oauthConsent.id })
      .from(oauthConsent)
      .where(or(...affected.map((holder) => and(eq(oauthConsent.userId, holder.userId), eq(oauthConsent.clientId, holder.clientId)))))
    await tx
      .delete(mcpEventSubscription)
      .where(and(inArray(mcpEventSubscription.consentId, consents), sql`${mcpEventSubscription.arguments}->>'space' = ${spacePath}`))
  }
  return affected
}

const counted = ({ name, archived, tasks }: ChannelWork): string => `#${name}${archived ? ', archiviato' : ''} (${tasks.length})`

export const changeStatus = async (
  userId: string,
  path: string,
  next: Exclude<SpaceStatus, 'draft'>
): Promise<{ opened: boolean; silenced: boolean }> => {
  const space = await managedSpace(db, userId, path)
  if (!space || !isShared(space)) {
    throw new SpaceError(missing)
  }
  if (next === 'archived' && space.status === 'active') {
    const work = await openWork(space.id)
    if (work.length) {
      throw new SpaceError(`Prima concludi o annulla i task aperti: ${work.map(counted).join(', ')}.`)
    }
  }
  const opened = space.status === 'draft' && next === 'active'
  if (opened) {
    await team.createChannel(homePath(path))
  }
  await db.transaction(async (tx) => {
    const current = await lockSpace(tx, userId, path)
    if (space.status !== current.status) {
      throw new SpaceError('Lo stato è cambiato. Aggiorna la pagina.')
    }
    if (current.status === next) {
      return
    }
    if (next !== 'active' && current.status !== 'active') {
      throw new SpaceError('Per archiviare, verifica prima lo spazio attivo.')
    }
    if (next === 'archived') {
      await withdraw(tx, space.id, path)
      await cancelInvitations(tx, space.id)
    }
    await tx.update(organization).set({ status: next }).where(eq(organization.id, space.id))
  })
  return { opened, silenced: next === 'active' || (await silenceSpace(space.id)) }
}

export const setConnection = async (userId: string, path: string, target: string, clientId: string, enabled: boolean): Promise<boolean> => {
  const { spaceId, withdrawn } = await db.transaction(async (tx) => {
    const space = await lockSpace(tx, userId, path)
    if (!enabled) {
      return { spaceId: space.id, withdrawn: await withdraw(tx, space.id, path, target, clientId) }
    }
    const active = await tx
      .select()
      .from(member)
      .where(and(eq(member.userId, target), eq(member.organizationId, space.id), eq(member.canConnect, true)))
    if (active.length === 0 || space.status !== 'active') {
      throw new SpaceError('Prima abilita la persona e lo spazio.')
    }
    const match = and(
      eq(spaceConnection.userId, target),
      eq(spaceConnection.clientId, clientId),
      eq(spaceConnection.organizationId, space.id)
    )
    await tx.delete(spaceConnection).where(and(match, eq(spaceConnection.access, 'none')))
    await tx.update(spaceConnection).set({ enabled: true }).where(match)
    return { spaceId: space.id, withdrawn: [] }
  })
  return await silenceAgents(spaceId, withdrawn)
}

type SpaceMember = typeof member.$inferSelect

const changeMember = async <Result>(
  userId: string,
  path: string,
  target: string,
  change: (tx: Tx, space: Awaited<ReturnType<typeof lockSpace>>, entry: SpaceMember) => Promise<Result>
): Promise<Result> =>
  await db.transaction(async (tx) => {
    const space = await lockSpace(tx, userId, path)
    const entries = await tx
      .select()
      .from(member)
      .where(and(eq(member.organizationId, space.id), eq(member.userId, target)))
      .for('update')
    const entry = entries.at(0)
    if (!entry || entry.role === 'owner') {
      throw new SpaceError(missing)
    }
    return await change(tx, space, entry)
  })

export const appointLead = async (userId: string, path: string, target: string) => {
  await changeMember(userId, path, target, async (tx, space, entry) => {
    if (entry.side !== 'client') {
      throw new SpaceError(missing)
    }
    if (space.lead !== target) {
      await closeDecisions(tx, space.id, { side: 'client' })
    }
    await tx.update(organization).set({ clientLeadId: target }).where(eq(organization.id, space.id))
  })
}

export const setCanConnect = async (userId: string, path: string, target: string, allowed: boolean): Promise<boolean> => {
  const { spaceId, withdrawn } = await changeMember(userId, path, target, async (tx, space, entry) => {
    await tx.update(member).set({ canConnect: allowed }).where(eq(member.id, entry.id))
    return { spaceId: space.id, withdrawn: allowed ? [] : await withdraw(tx, space.id, path, target) }
  })
  return await silenceAgents(spaceId, withdrawn)
}

const leavePrivateChannels = async (tx: Tx, spaceId: string, userId: string) => {
  const ofSpace = tx.select({ path: spaceChannel.path }).from(spaceChannel).where(eq(spaceChannel.organizationId, spaceId))
  await tx.delete(channelMember).where(and(eq(channelMember.userId, userId), inArray(channelMember.path, ofSpace)))
}

export const removeMember = async (userId: string, path: string, target: string): Promise<boolean> => {
  const spaceId = await changeMember(userId, path, target, async (tx, space, entry) => {
    await withdraw(tx, space.id, path, target)
    await tx.delete(spaceConnection).where(and(eq(spaceConnection.organizationId, space.id), eq(spaceConnection.userId, target)))
    if (space.lead === target) {
      await tx.update(organization).set({ clientLeadId: null }).where(eq(organization.id, space.id))
    }
    await leavePrivateChannels(tx, space.id, target)
    await tx.delete(member).where(eq(member.id, entry.id))
    await closeDecisions(tx, space.id, { deciderId: target })
    return space.id
  })
  return await settleDeparture({ id: spaceId, path }, target)
}

export const roster = async (space: Space) => {
  const [people, connections] = await Promise.all([
    db
      .select({
        id: user.id,
        handle: profile.handle,
        name: personName,
        email: user.email,
        side: member.side,
        canConnect: member.canConnect,
        contact: isContact,
        owner: sql<boolean>`${member.role} = 'owner'`,
        suspended,
      })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .innerJoin(organization, eq(organization.id, member.organizationId))
      .leftJoin(profile, eq(profile.userId, member.userId))
      .where(eq(member.organizationId, space.id))
      .orderBy(member.createdAt),
    db
      .select({
        clientId: spaceConnection.clientId,
        client: sql<string>`coalesce(${oauthClient.name}, 'Applicazione')`,
        userId: spaceConnection.userId,
        enabled: spaceConnection.enabled,
        names: sql<string[]>`array_remove(array_agg(${mcpAgentIdentity.agentName} order by ${mcpAgentIdentity.createdAt}), null)`,
        seen: max(mcpAgentIdentity.lastSeenAt),
        authorized: sql<boolean>`coalesce(${usableConsent} and ${spaceConnection.access} <> 'none' and ${spaceConnection.enabled}, false)`,
        write: sql<boolean>`coalesce(${spaceConnection.access} = 'write' and ${grantsWrite}, false)`,
      })
      .from(spaceConnection)
      .innerJoin(oauthClient, connectionClient)
      .leftJoin(oauthConsent, connectionConsent)
      .leftJoin(mcpAgentIdentity, contacted({ ...getTableColumns(spaceConnection), authorizedAt: oauthConsent.updatedAt }))
      .where(and(eq(spaceConnection.organizationId, space.id), or(ne(spaceConnection.access, 'none'), eq(spaceConnection.enabled, false))))
      .groupBy(spaceConnection.userId, spaceConnection.clientId, spaceConnection.organizationId, oauthClient.id, oauthConsent.id)
      .orderBy(spaceConnection.createdAt),
  ])
  return {
    people,
    connections: connections.map(({ names, client, ...row }) => ({ ...row, name: names.join(', ') || client })),
  }
}
