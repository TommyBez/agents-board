import 'server-only'
import { randomUUID } from 'node:crypto'

import { and, eq, exists, gt, gte, isNull, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'

import { db } from '@/lib/db'
import { mcpAgentIdentity, spaceConnection } from '@/lib/db/schema'

import { contacted, grantedConnection } from './live'

export const CHECK_MINUTES = 10
export const CLEARED_CHECK = { checkId: null, checkRequestedAt: null, confirmedAt: null }

export type CheckState = 'new' | 'waiting' | 'verified' | 'expired'

export const checkState = (
  { authorizedAt, checkRequestedAt, confirmedAt }: { authorizedAt: Date; checkRequestedAt: Date | null; confirmedAt: Date | null },
  now: Date
): { state: CheckState; until: Date | null; confirmedAt: Date | null } => {
  if (!checkRequestedAt || checkRequestedAt < authorizedAt) {
    return { state: 'new', until: null, confirmedAt: null }
  }
  const until = new Date(checkRequestedAt.getTime() + CHECK_MINUTES * 60_000)
  const unconfirmed = now < until ? 'waiting' : 'expired'
  return { state: confirmedAt ? 'verified' : unconfirmed, until, confirmedAt }
}

export interface ConnectedAgent {
  userId: string
  spaceId: string
  clientId: string
}

const answering = (...conditions: (SQL | undefined)[]) =>
  db
    .select({ checkId: grantedConnection.checkId })
    .from(grantedConnection)
    .where(
      and(
        grantedConnection.live,
        exists(db.select({ profile: mcpAgentIdentity.profile }).from(mcpAgentIdentity).where(contacted(grantedConnection))),
        ...conditions
      )
    )

const requestedOf = ({ userId, spaceId, clientId }: ConnectedAgent) =>
  and(
    eq(grantedConnection.userId, userId),
    eq(grantedConnection.organizationId, spaceId),
    eq(grantedConnection.clientId, clientId),
    gte(grantedConnection.checkRequestedAt, grantedConnection.authorizedAt),
    gt(grantedConnection.checkRequestedAt, sql`now() - make_interval(mins => ${CHECK_MINUTES})`)
  )

export const beginCheck = async (userId: string, clientId: string): Promise<boolean> => {
  const { rowCount } = await db
    .update(spaceConnection)
    .set({ checkId: randomUUID(), checkRequestedAt: sql`now()`, confirmedAt: null })
    .where(
      and(
        eq(spaceConnection.userId, userId),
        eq(spaceConnection.clientId, clientId),
        exists(answering(eq(grantedConnection.userId, userId), eq(grantedConnection.clientId, clientId)))
      )
    )
  return rowCount === 1
}

export const pendingCheck = async (agent: ConnectedAgent): Promise<string | null> => {
  const [pending] = await answering(requestedOf(agent), isNull(grantedConnection.confirmedAt))
  return pending?.checkId ?? null
}

export const confirmCheck = async (agent: ConnectedAgent, checkId: string): Promise<boolean> => {
  const { rowCount } = await db
    .update(spaceConnection)
    .set({ confirmedAt: sql`coalesce(${spaceConnection.confirmedAt}, now())` })
    .where(
      and(
        eq(spaceConnection.userId, agent.userId),
        eq(spaceConnection.clientId, agent.clientId),
        eq(spaceConnection.checkId, checkId),
        exists(answering(requestedOf(agent)))
      )
    )
  return rowCount === 1
}
