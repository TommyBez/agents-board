import { and, desc, eq, sql } from 'drizzle-orm'
import { QueryBuilder } from 'drizzle-orm/pg-core'

import { activeAccount } from '../accounts/status'
import type { Database } from '../db/database'
import { member, organization, profile, user } from '../db/schema'
import { INTERNAL } from './identity'
import type { Side } from './identity'
import type { Space } from './model'

export const isContact = sql<boolean>`(${member.role} = 'owner' or ${organization.clientLeadId} is not distinct from ${member.userId})`

export const activeMembership = new QueryBuilder()
  .select({
    id: organization.id,
    name: organization.name,
    path: organization.slug,
    status: organization.status,
    purpose: organization.purpose,
    example: organization.example,
    side: member.side,
    manager: sql<boolean>`${member.role} = 'owner'`.as('manager'),
    canConnect: member.canConnect,
    reminders: member.reminders,
    welcomed: sql<boolean>`${member.welcomedAt} is not null`.as('welcomed'),
    contact: isContact.as('contact'),
    userId: member.userId,
    email: user.email,
    joinedAt: member.createdAt,
  })
  .from(member)
  .innerJoin(organization, eq(organization.id, member.organizationId))
  .innerJoin(user, and(eq(user.id, member.userId), activeAccount))
  .as('active_membership')

export const spaceColumns = {
  id: activeMembership.id,
  name: activeMembership.name,
  path: activeMembership.path,
  status: activeMembership.status,
  purpose: activeMembership.purpose,
  example: activeMembership.example,
  side: activeMembership.side,
  manager: activeMembership.manager,
  canConnect: activeMembership.canConnect,
  reminders: activeMembership.reminders,
  welcomed: activeMembership.welcomed,
  contact: activeMembership.contact,
}

export const spacesOf = async (db: Database, userId: string): Promise<Space[]> =>
  await db
    .select(spaceColumns)
    .from(activeMembership)
    .where(eq(activeMembership.userId, userId))
    .orderBy(desc(eq(activeMembership.id, INTERNAL)), sql`lower(${activeMembership.name})`, activeMembership.id)

export const dismissWelcome = async (db: Database, userId: string, organizationId: string) => {
  await db
    .update(member)
    .set({ welcomedAt: sql`now()` })
    .where(and(eq(member.userId, userId), eq(member.organizationId, organizationId)))
}

export interface Contact {
  userId: string
  handle: string
}

export const contactOf = async (db: Database, organizationId: string, side: Side): Promise<Contact | null> => {
  const contacts = await db
    .select({ userId: activeMembership.userId, handle: profile.handle })
    .from(activeMembership)
    .innerJoin(profile, eq(profile.userId, activeMembership.userId))
    .where(and(eq(activeMembership.id, organizationId), eq(activeMembership.side, side), activeMembership.contact))
    .orderBy(activeMembership.joinedAt)
    .limit(1)
  return contacts.at(0) ?? null
}
