import 'server-only'
import { randomBytes } from 'node:crypto'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { isValidEmail, normalizeEmail } from '@/lib/accounts/credentials'
import { INVITE_TTL_MS } from '@/lib/accounts/routes'
import { auth } from '@/lib/auth'
import { team } from '@/lib/board'
import { channelAccess } from '@/lib/channels/visibility'
import { scopedBoard } from '@/lib/board/scope'
import { db, pool } from '@/lib/db'
import {
  invitation,
  member,
  oauthAccessToken,
  oauthConsent,
  oauthRefreshToken,
  organization,
  spaceChannel,
  spaceConnection,
  spaceDecision,
} from '@/lib/db/schema'
import type { SessionMember } from '@/lib/session'
import { spaceFor } from './access'
import { DEFAULT_EXAMPLE, SpaceError, type SpaceStatus } from './model'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
const missing = 'Spazio non disponibile.'

export async function createSpace(
  viewer: Pick<SessionMember, 'userId' | 'isAdmin' | 'internal'>,
  name: string,
  purpose: string,
  example: string,
  address = '',
) {
  if (!viewer.internal || !viewer.isAdmin) throw new SpaceError(missing)
  if (!name.trim() || name.length > 64 || !purpose.trim() || purpose.length > 240 || example.length > 500) {
    throw new SpaceError('Indica il nome del cliente e lo scopo della collaborazione.')
  }
  const email = normalizeEmail(address)
  if (email && !isValidEmail(email)) throw new SpaceError('Controlla l’indirizzo del primo contatto.')
  const slug = 's-' + randomBytes(12).toString('hex')
  const space = await auth.api.createOrganization({
    body: { name: name.trim(), slug, userId: viewer.userId, keepCurrentActiveOrganization: true },
  })
  if (!space) throw new SpaceError(missing)
  await db
    .update(organization)
    .set({ purpose: purpose.trim(), example: example.trim() || DEFAULT_EXAMPLE })
    .where(eq(organization.id, space.id))
  if (email)
    await db
      .insert(invitation)
      .values({
        id: randomBytes(32).toString('hex'),
        organizationId: space.id,
        email,
        status: 'draft',
        inviterId: viewer.userId,
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      })
  return slug
}

async function lockSpace(tx: Tx, userId: string, path: string) {
  const [space] = await tx
    .select({ id: organization.id, status: organization.status, lead: organization.clientLeadId })
    .from(organization)
    .innerJoin(member, eq(member.organizationId, organization.id))
    .where(and(eq(organization.slug, path), eq(member.userId, userId), eq(member.role, 'owner'), sql`${organization.id} <> 'interno'`))
    .for('update')
  if (!space) throw new SpaceError(missing)
  return space
}

async function withdraw(tx: Tx, spaceId: string, userId?: string, clientId?: string) {
  const conditions = and(
    eq(spaceConnection.organizationId, spaceId),
    userId ? eq(spaceConnection.userId, userId) : undefined,
    clientId ? eq(spaceConnection.clientId, clientId) : undefined,
  )
  const affected = await tx
    .update(spaceConnection)
    .set({ enabled: false })
    .where(conditions)
    .returning({ user: spaceConnection.userId, client: spaceConnection.clientId })
  for (const binding of affected) {
    const matches = (table: typeof oauthConsent | typeof oauthRefreshToken | typeof oauthAccessToken) =>
      and(eq(table.userId, binding.user), eq(table.clientId, binding.client))
    await tx.delete(oauthConsent).where(matches(oauthConsent))
    for (const table of [oauthRefreshToken, oauthAccessToken])
      await tx
        .update(table)
        .set({ revoked: sql`now()` })
        .where(matches(table))
  }
}

export async function changeStatus(userId: string, path: string, next: SpaceStatus) {
  const space = await spaceFor(pool, userId, path, true)
  if (!space || !['active', 'paused', 'archived'].includes(next)) throw new SpaceError(missing)
  if (next === 'archived' && space.status === 'active') {
    const board = scopedBoard(await channelAccess(pool, userId, { organizationId: space.id }), 't-board')
    const open = await board.tasks.list({ channel: path, state: 'open', limit: 1 })
    if (open.tasks.length) throw new SpaceError('Prima concludi o annulla gli incarichi aperti.')
  }
  if (space.status === 'draft' && next === 'active') {
    const channel = await team.createChannel(path)
    if (channel.created) await db.insert(spaceChannel).values({ path, organizationId: space.id, name: 'Richieste' }).onConflictDoNothing()
    const owned = await db
      .select()
      .from(spaceChannel)
      .where(and(eq(spaceChannel.path, path), eq(spaceChannel.organizationId, space.id)))
    if (!owned.length) throw new SpaceError('Questo canale è già in uso. Crea un nuovo spazio.')
  }
  await db.transaction(async (tx) => {
    const current = await lockSpace(tx, userId, path)
    if (space.status !== current.status) throw new SpaceError('Lo stato è cambiato. Aggiorna la pagina.')
    if (current.status === next) return
    if (next === 'active' && !['draft', 'paused', 'archived'].includes(current.status)) throw new SpaceError(missing)
    if (next !== 'active' && current.status !== 'active') throw new SpaceError('Per archiviare, verifica prima lo spazio attivo.')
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

export async function revokeInvitation(userId: string, path: string, id: string) {
  await db.transaction(async (tx) => {
    const space = await lockSpace(tx, userId, path)
    await tx
      .update(invitation)
      .set({ status: 'canceled' })
      .where(and(eq(invitation.id, id), eq(invitation.organizationId, space.id), inArray(invitation.status, ['pending', 'draft'])))
  })
}

export async function setConnection(userId: string, path: string, target: string, clientId: string, enabled: boolean) {
  if (!clientId || !target) throw new SpaceError(missing)
  await db.transaction(async (tx) => {
    const space = await lockSpace(tx, userId, path)
    if (!enabled) return withdraw(tx, space.id, target, clientId)
    const [active] = await tx
      .select()
      .from(member)
      .where(and(eq(member.userId, target), eq(member.organizationId, space.id), eq(member.canConnect, true)))
    if (!active || space.status !== 'active') throw new SpaceError('Prima abilita la persona e lo spazio.')
    await tx
      .update(spaceConnection)
      .set({ enabled: true })
      .where(and(eq(spaceConnection.userId, target), eq(spaceConnection.clientId, clientId), eq(spaceConnection.organizationId, space.id)))
  })
}

export async function changeParticipant(userId: string, path: string, target: string, action: 'lead' | 'remove' | 'allow' | 'stop') {
  await db.transaction(async (tx) => {
    const space = await lockSpace(tx, userId, path)
    const [entry] = await tx
      .select()
      .from(member)
      .where(and(eq(member.organizationId, space.id), eq(member.userId, target)))
      .for('update')
    if (!entry || entry.role === 'owner') throw new SpaceError(missing)
    if (action === 'lead') {
      if (entry.side !== 'client') throw new SpaceError(missing)
      if (space.lead !== target)
        await tx
          .update(spaceDecision)
          .set({ status: 'superseded' })
          .where(
            and(
              eq(spaceDecision.organizationId, space.id),
              eq(spaceDecision.side, 'client'),
              inArray(spaceDecision.status, ['preparing', 'waiting', 'answered']),
            ),
          )
      await tx.update(organization).set({ clientLeadId: target }).where(eq(organization.id, space.id))
      return
    }
    if (action === 'remove' || action === 'stop') await withdraw(tx, space.id, target)
    if (action === 'remove') {
      if (space.lead === target) await tx.update(organization).set({ clientLeadId: null }).where(eq(organization.id, space.id))
      await tx.delete(member).where(eq(member.id, entry.id))
      await tx
        .update(spaceDecision)
        .set({ status: 'superseded' })
        .where(
          and(
            eq(spaceDecision.organizationId, space.id),
            eq(spaceDecision.deciderId, target),
            inArray(spaceDecision.status, ['preparing', 'waiting', 'answered']),
          ),
        )
    } else
      await tx
        .update(member)
        .set({ canConnect: action === 'allow' })
        .where(eq(member.id, entry.id))
  })
}

export async function roster(userId: string, path: string) {
  const space = await spaceFor(pool, userId, path, true)
  if (!space) return null
  const [people, connections, invites] = await Promise.all([
    pool.query<{
      id: string
      handle: string | null
      name: string
      email: string
      side: 'client' | 'studio'
      canConnect: boolean
      lead: boolean
      owner: boolean
      suspended: boolean
    }>(
      `select u.id,p.handle,concat(p."firstName",' ',p."lastName") as name,u.email,m.side,m."canConnect",
        o."clientLeadId" is not distinct from u.id as lead,m.role='owner' as owner,u."suspendedAt" is not null as suspended
       from member m join "user" u on u.id=m."userId" join organization o on o.id=m."organizationId"
       left join profile p on p."userId"=m."userId" where m."organizationId"=$1 order by m."createdAt"`,
      [space.id],
    ),
    pool.query<{
      clientId: string
      client: string
      userId: string
      purpose: string
      enabled: boolean
      name: string | null
      seen: Date | null
      authorized: boolean
      write: boolean
    }>(
      `select sc."clientId",coalesce(c.name,'Applicazione') as client,sc."userId",sc.purpose,sc.enabled,
      i."agentName" as name,i."lastSeenAt" as seen,g.id is not null and not coalesce(c.disabled,false) as authorized,
      coalesce(g.scopes @> '["board:write"]'::jsonb,false) as write
      from space_connection sc join "oauthClient" c on c."clientId"=sc."clientId"
      left join "oauthConsent" g on g."userId"=sc."userId" and g."clientId"=sc."clientId"
      left join mcp_agent_identity i on i.profile=sc.profile and i."clientId"=sc."clientId" and i."deletedAt" is null and i."lastSeenAt">=g."updatedAt"
      where sc."organizationId"=$1 order by sc."createdAt"`,
      [space.id],
    ),
    db
      .select()
      .from(invitation)
      .where(eq(invitation.organizationId, space.id))
      .orderBy(sql`${invitation.createdAt} desc`),
  ])
  return { space, people: people.rows, connections: connections.rows, invites }
}
