import 'server-only'
import { and, desc, eq, getTableColumns, inArray, max, sql } from 'drizzle-orm'

import { isValidEmail, normalizeEmail } from '@/lib/accounts/credentials'
import { personName, suspended } from '@/lib/accounts/membership'
import { auth } from '@/lib/auth'
import { team } from '@/lib/board'
import { scopedBoard } from '@/lib/board/scope'
import { channelAccess } from '@/lib/channels/visibility'
import { connectionClient, connectionConsent, contacted, grantsWrite, usableConsent } from '@/lib/connections/live'
import { revokeGrants } from '@/lib/connections/revoke'
import type { GrantHolder } from '@/lib/connections/revoke'
import { db } from '@/lib/db'
import type { Tx } from '@/lib/db'
import {
  channelMember,
  invitation,
  mcpAgentIdentity,
  member,
  oauthClient,
  oauthConsent,
  organization,
  profile,
  spaceChannel,
  spaceConnection,
  user,
} from '@/lib/db/schema'
import type { SessionMember } from '@/lib/session'

import { managedClientSpace } from './access'
import { withdrawDecisions } from './decisions'
import { settleDeparture, silenceAgents } from './departure'
import { webName } from './directory'
import { newSharedPath } from './identity'
import { MAX_EXAMPLE, MAX_SPACE_NAME, MAX_SPACE_PURPOSE } from './limits'
import { isContact } from './membership'
import { DEFAULT_EXAMPLE, SpaceError } from './model'
import type { Space, SpaceStatus } from './model'

const missing = 'Spazio non disponibile.'

export const createSpace = async (
  viewer: Pick<SessionMember, 'userId' | 'isAdmin'>,
  name: string,
  purpose: string,
  example: string,
  address = ''
) => {
  if (!viewer.isAdmin) {
    throw new SpaceError(missing)
  }
  if (
    !name.trim() ||
    name.length > MAX_SPACE_NAME ||
    !purpose.trim() ||
    purpose.length > MAX_SPACE_PURPOSE ||
    example.length > MAX_EXAMPLE
  ) {
    throw new SpaceError('Indica il nome del cliente e lo scopo della collaborazione.')
  }
  const email = normalizeEmail(address)
  if (email && !isValidEmail(email)) {
    throw new SpaceError('Controlla l’indirizzo del primo contatto.')
  }
  const slug = newSharedPath()
  const space = await auth.api.createOrganization({
    body: { name: name.trim(), slug, userId: viewer.userId, keepCurrentActiveOrganization: true },
  })
  await db
    .update(organization)
    .set({ purpose: purpose.trim(), example: example.trim() || DEFAULT_EXAMPLE, firstContactEmail: email || null })
    .where(eq(organization.id, space.id))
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

const withdraw = async (tx: Tx, spaceId: string, userId?: string, clientId?: string): Promise<GrantHolder[]> => {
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
  await revokeGrants(tx, affected)
  return affected
}

export const changeStatus = async (userId: string, path: string, next: Exclude<SpaceStatus, 'draft'>) => {
  const space = await managedClientSpace(db, userId, path)
  if (!space) {
    throw new SpaceError(missing)
  }
  if (next === 'archived' && space.status === 'active') {
    const board = scopedBoard(await channelAccess(db, userId, { organizationId: space.id }), 't-board')
    const open = await board.tasks.list({ channel: path, state: 'open', limit: 1 })
    if (open.tasks.length) {
      throw new SpaceError('Prima concludi o annulla gli incarichi aperti.')
    }
  }
  if (space.status === 'draft' && next === 'active') {
    const channel = await team.createChannel(path)
    if (channel.created) {
      await db.insert(spaceChannel).values({ path, organizationId: space.id }).onConflictDoNothing()
    }
    const owned = await db
      .select()
      .from(spaceChannel)
      .where(and(eq(spaceChannel.path, path), eq(spaceChannel.organizationId, space.id)))
    if (!owned.length) {
      throw new SpaceError('Questo canale è già in uso. Crea un nuovo spazio.')
    }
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
      await withdraw(tx, space.id)
      await tx
        .update(invitation)
        .set({ status: 'canceled' })
        .where(and(eq(invitation.organizationId, space.id), eq(invitation.status, 'pending')))
    }
    await tx.update(organization).set({ status: next }).where(eq(organization.id, space.id))
  })
}

export const revokeInvitation = async (userId: string, path: string, id: string) => {
  await db.transaction(async (tx) => {
    const space = await lockSpace(tx, userId, path)
    await tx
      .update(invitation)
      .set({ status: 'canceled' })
      .where(and(eq(invitation.id, id), eq(invitation.organizationId, space.id), eq(invitation.status, 'pending')))
  })
}

export const setConnection = async (userId: string, path: string, target: string, clientId: string, enabled: boolean): Promise<boolean> => {
  const { spaceId, withdrawn } = await db.transaction(async (tx) => {
    const space = await lockSpace(tx, userId, path)
    if (!enabled) {
      return { spaceId: space.id, withdrawn: await withdraw(tx, space.id, target, clientId) }
    }
    const active = await tx
      .select()
      .from(member)
      .where(and(eq(member.userId, target), eq(member.organizationId, space.id), eq(member.canConnect, true)))
    if (active.length === 0 || space.status !== 'active') {
      throw new SpaceError('Prima abilita la persona e lo spazio.')
    }
    await tx
      .update(spaceConnection)
      .set({ enabled: true })
      .where(and(eq(spaceConnection.userId, target), eq(spaceConnection.clientId, clientId), eq(spaceConnection.organizationId, space.id)))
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
      await withdrawDecisions(tx, space.id, { side: 'client' })
    }
    await tx.update(organization).set({ clientLeadId: target }).where(eq(organization.id, space.id))
  })
}

export const setCanConnect = async (userId: string, path: string, target: string, allowed: boolean): Promise<boolean> => {
  const { spaceId, withdrawn } = await changeMember(userId, path, target, async (tx, space, entry) => {
    await tx.update(member).set({ canConnect: allowed }).where(eq(member.id, entry.id))
    return { spaceId: space.id, withdrawn: allowed ? [] : await withdraw(tx, space.id, target) }
  })
  return await silenceAgents(spaceId, withdrawn)
}

const leavePrivateChannels = async (tx: Tx, spaceId: string, userId: string) => {
  const ofSpace = tx.select({ path: spaceChannel.path }).from(spaceChannel).where(eq(spaceChannel.organizationId, spaceId))
  await tx.delete(channelMember).where(and(eq(channelMember.userId, userId), inArray(channelMember.path, ofSpace)))
}

export const removeMember = async (userId: string, path: string, target: string): Promise<boolean> => {
  const spaceId = await changeMember(userId, path, target, async (tx, space, entry) => {
    await withdraw(tx, space.id, target)
    await tx.delete(spaceConnection).where(and(eq(spaceConnection.organizationId, space.id), eq(spaceConnection.userId, target)))
    if (space.lead === target) {
      await tx.update(organization).set({ clientLeadId: null }).where(eq(organization.id, space.id))
    }
    await leavePrivateChannels(tx, space.id, target)
    await tx.delete(member).where(eq(member.id, entry.id))
    await withdrawDecisions(tx, space.id, { deciderId: target })
    return space.id
  })
  return await settleDeparture(spaceId, target)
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
        purpose: spaceConnection.purpose,
        enabled: spaceConnection.enabled,
        names: sql<string[]>`array_remove(array_agg(${mcpAgentIdentity.agentName} order by ${mcpAgentIdentity.createdAt}), null)`,
        seen: max(mcpAgentIdentity.lastSeenAt),
        authorized: sql<boolean>`coalesce(${usableConsent}, false)`,
        write: sql<boolean>`coalesce(${grantsWrite}, false)`,
      })
      .from(spaceConnection)
      .innerJoin(oauthClient, connectionClient)
      .leftJoin(oauthConsent, connectionConsent)
      .leftJoin(mcpAgentIdentity, contacted({ ...getTableColumns(spaceConnection), authorizedAt: oauthConsent.updatedAt }))
      .where(eq(spaceConnection.organizationId, space.id))
      .groupBy(spaceConnection.userId, spaceConnection.clientId, oauthClient.id, oauthConsent.id)
      .orderBy(spaceConnection.createdAt),
  ])
  return {
    people,
    connections: connections.map(({ names, client, ...row }) => ({ ...row, name: names.map(webName).join(', ') || client })),
  }
}

export const spaceInvitations = (space: Space) =>
  db.select().from(invitation).where(eq(invitation.organizationId, space.id)).orderBy(desc(invitation.createdAt))

export const firstContactEmail = async (space: Space): Promise<string | null> => {
  const [row] = await db.select({ email: organization.firstContactEmail }).from(organization).where(eq(organization.id, space.id))
  return row.email
}
