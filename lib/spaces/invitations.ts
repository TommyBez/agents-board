import 'server-only'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, eq, gt, inArray, sql } from 'drizzle-orm'
import { isValidEmail, normalizeEmail } from '@/lib/accounts/credentials'
import { fullName } from '@/lib/accounts/profile'
import { inviteUrl, INVITE_TTL_MS } from '@/lib/accounts/routes'
import { adminEmail } from '@/lib/accounts/status'
import { APP_URL } from '@/lib/app-url'
import { db, pool } from '@/lib/db'
import { invitation, member, organization, profile, user } from '@/lib/db/schema'
import { sendEmail, spaceInviteEmail } from '@/lib/email'
import { spaceFor } from './access'
import { SPACE_INVITE, SpaceError, type Side } from './model'

const digest = (token: string) => createHash('sha256').update(token).digest('hex')
const unavailable = 'L’invito non è più disponibile. Chiedi al referente un nuovo invito.'

export async function findSpaceInvitation(token: string) {
  if (!SPACE_INVITE.test(token)) return null
  const [record] = await db
    .select({ email: invitation.email, firstName: profile.firstName, lastName: profile.lastName })
    .from(invitation)
    .innerJoin(organization, eq(organization.id, invitation.organizationId))
    .innerJoin(profile, eq(profile.userId, invitation.inviterId))
    .where(
      and(
        eq(invitation.id, digest(token)),
        eq(invitation.status, 'pending'),
        eq(organization.status, 'active'),
        gt(invitation.expiresAt, new Date()),
      ),
    )
  return record ? { email: record.email, inviter: fullName(record.firstName, record.lastName) } : null
}

export async function inviteToSpace(userId: string, path: string, address: string, side: Side, canConnect: boolean) {
  const email = normalizeEmail(address)
  if (!isValidEmail(email) || !['client', 'studio'].includes(side)) throw new SpaceError('Controlla l’indirizzo email.')
  const space = await spaceFor(pool, userId, path, true)
  if (!space || space.status !== 'active') throw new SpaceError('Per invitare qualcuno, attiva prima lo spazio.')
  const token = 'sp_' + randomBytes(32).toString('base64url')
  const id = digest(token)
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS)
  const inviter = await db.transaction(async (tx) => {
    const [active] = await tx
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, space.id), eq(organization.status, 'active')))
      .for('update')
    if (!active) throw new SpaceError(unavailable)
    const [owner] = await tx
      .select({ firstName: profile.firstName, lastName: profile.lastName })
      .from(member)
      .innerJoin(profile, eq(member.userId, profile.userId))
      .where(and(eq(member.userId, userId), eq(member.organizationId, space.id), eq(member.role, 'owner')))
    if (!owner) throw new SpaceError(unavailable)
    const memberships = await tx
      .select({ id: member.organizationId })
      .from(user)
      .innerJoin(member, eq(member.userId, user.id))
      .where(eq(sql`lower(${user.email})`, email))
    if (memberships.some((row) => row.id === space.id)) throw new SpaceError('Questa persona fa già parte dello spazio.')
    if (side === 'studio' && !memberships.some((row) => row.id === 'interno')) throw new SpaceError('Prima aggiungi questa persona a Interno.')
    if (side === 'client' && email === adminEmail()) throw new SpaceError('L’amministratore fa parte dello studio.')
    await tx
      .update(invitation)
      .set({ status: 'canceled' })
      .where(and(eq(invitation.organizationId, space.id), eq(invitation.email, email), inArray(invitation.status, ['pending', 'draft'])))
    await tx.insert(invitation).values({ id, organizationId: space.id, email, side, canConnect, inviterId: userId, expiresAt })
    return fullName(owner.firstName, owner.lastName)
  })
  try {
    await sendEmail(
      spaceInviteEmail(email, { inviter, canConnect, space: space.name, purpose: space.purpose, url: inviteUrl(APP_URL, token), expiresAt }),
    )
    await db.update(invitation).set({ sentAt: new Date() }).where(eq(invitation.id, id))
  } catch {
    throw new SpaceError('Invito preparato. Invio non confermato, puoi riprovare dalla lista degli inviti.')
  }
}

export interface SpaceInvitation {
  id: string
  name: string
  path: string
  purpose: string
  inviter: string
  canConnect: boolean
  status: string
  side: Side
  expiresAt: Date
}

export async function pendingInvitations(userId: string, id?: string) {
  const { rows } = await pool.query<SpaceInvitation>(
    `select i.id, o.name, o.slug as path, o.purpose, concat(p."firstName",' ',p."lastName") as inviter,
        i."canConnect", i.status, i.side, i."expiresAt"
     from invitation i join organization o on o.id = i."organizationId" and o.status='active'
     join profile p on p."userId" = i."inviterId"
     join "user" u on lower(u.email) = i.email and u."emailVerified" and u."suspendedAt" is null
     where u.id=$1 and case when $2::text is null then i."sentAt" is not null else i.id=$2 end
       and ((i.status='pending' and i."expiresAt">now()) or
         ($2::text is not null and i.status='accepted' and i."acceptedBy" = u.id and exists(select 1 from member m where m."userId"=u.id and m."organizationId"=o.id)))
     order by i."createdAt" desc`,
    [userId, id ?? null],
  )
  return rows
}

export async function invitationFor(token: string, userId: string) {
  if (!SPACE_INVITE.test(token)) return null
  return (await pendingInvitations(userId, digest(token)))[0] ?? null
}

export async function acceptInvitation(userId: string, token: string) {
  if (!SPACE_INVITE.test(token)) throw new SpaceError(unavailable)
  return accept(userId, digest(token), false)
}

export async function resumeInvitation(userId: string, id: string) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw new SpaceError(unavailable)
  return accept(userId, id, true)
}

async function accept(userId: string, id: string, requireSent: boolean) {
  return db.transaction(async (tx) => {
    const [match] = await tx
      .select({
        id: invitation.id,
        status: invitation.status,
        path: organization.slug,
        user: invitation.acceptedBy,
        side: invitation.side,
        canConnect: invitation.canConnect,
        spaceId: organization.id,
        lead: organization.clientLeadId,
        expiry: invitation.expiresAt,
      })
      .from(invitation)
      .innerJoin(organization, eq(organization.id, invitation.organizationId))
      .innerJoin(user, eq(sql`lower(${user.email})`, invitation.email))
      .where(
        and(
          eq(invitation.id, id),
          eq(organization.status, 'active'),
          eq(user.id, userId),
          requireSent ? sql`${invitation.sentAt} is not null` : undefined,
          eq(user.emailVerified, true),
          sql`${user.suspendedAt} is null`,
        ),
      )
      .for('update')
    if (!match) throw new SpaceError(unavailable)
    const memberships = await tx.select({ id: member.organizationId }).from(member).where(eq(member.userId, userId))
    if (match.status === 'accepted' && match.user === userId && memberships.some((row) => row.id === match.spaceId)) return match.path
    if (match.side === 'studio' && !memberships.some((row) => row.id === 'interno')) throw new SpaceError(unavailable)
    if (match.status !== 'pending' || match.expiry <= new Date()) throw new SpaceError(unavailable)
    const [inserted] = await tx
      .insert(member)
      .values({ id: randomUUID(), organizationId: match.spaceId, userId, side: match.side, canConnect: match.canConnect })
      .onConflictDoNothing()
      .returning({ id: member.id })
    if (!inserted) throw new SpaceError(unavailable)
    await tx.update(invitation).set({ status: 'accepted', acceptedBy: userId }).where(eq(invitation.id, match.id))
    if (match.side === 'client' && !match.lead) {
      await tx.update(organization).set({ clientLeadId: userId }).where(eq(organization.id, match.spaceId))
    }
    return match.path
  })
}
