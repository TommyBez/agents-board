import { and, eq, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'

import { adminEmail } from '../accounts/status'
import type { AgentLevel } from '../agents'
import type { Database } from '../db/database'
import { profile, spaceAgent } from '../db/schema'
import { activeMembership } from './membership'

const givesWork = () =>
  or(
    eq(spaceAgent.level, 'everyone'),
    and(eq(spaceAgent.level, 'team'), eq(activeMembership.side, 'team')),
    and(eq(spaceAgent.level, 'administrator'), eq(sql`lower(${activeMembership.email})`, adminEmail()))
  )

const whoGivesWork = (db: Database, spaceId: string, ...conditions: SQL[]) =>
  db
    .select({ agent: spaceAgent.agent, userId: activeMembership.userId, handle: profile.handle })
    .from(spaceAgent)
    .innerJoin(activeMembership, eq(activeMembership.id, spaceAgent.organizationId))
    .innerJoin(profile, eq(profile.userId, activeMembership.userId))
    .where(and(eq(spaceAgent.organizationId, spaceId), givesWork(), ...conditions))

const isOpen = eq(activeMembership.status, 'active')

export const agentsFor = async (db: Database, userId: string, spaceId: string): Promise<ReadonlySet<string>> => {
  const rows = await whoGivesWork(db, spaceId, isOpen, eq(activeMembership.userId, userId))
  return new Set(rows.map(({ agent }) => agent))
}

export const giversOf = async (db: Database, agent: string, spaceId: string): Promise<{ userId: string; handle: string }[]> => {
  const rows = await whoGivesWork(db, spaceId, isOpen, eq(spaceAgent.agent, agent))
  return rows.map(({ userId, handle }) => ({ userId, handle }))
}

export const allowedByLevel = async (db: Database, agent: string, spaceId: string): Promise<ReadonlySet<string>> => {
  const rows = await whoGivesWork(db, spaceId, eq(spaceAgent.agent, agent))
  return new Set(rows.map(({ userId }) => userId))
}

export const levelsIn = async (db: Database, spaceId: string): Promise<ReadonlyMap<string, AgentLevel>> => {
  const rows = await db
    .select({ agent: spaceAgent.agent, level: spaceAgent.level })
    .from(spaceAgent)
    .where(eq(spaceAgent.organizationId, spaceId))
  return new Map(rows.map(({ agent, level }) => [agent, level]))
}

export const setLevel = async (db: Database, spaceId: string, agent: string, level: AgentLevel): Promise<void> => {
  await db
    .update(spaceAgent)
    .set({ level })
    .where(and(eq(spaceAgent.organizationId, spaceId), eq(spaceAgent.agent, agent)))
}
