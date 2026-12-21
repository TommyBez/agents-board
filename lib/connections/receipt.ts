import 'server-only'
import { randomUUID } from 'node:crypto'

import { pool } from '@/lib/db'

import { contacted, grantedConnections, isLive } from './live'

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
  profile: string
}

const answering = `${grantedConnections}
  join mcp_agent_identity i on ${contacted} and i.profile = sc.profile
  where ${isLive}`

const requested = `${answering} and sc."userId" = $1 and sc."organizationId" = $2 and sc.profile = $3
  and sc."checkRequestedAt" >= g."updatedAt" and sc."checkRequestedAt" > now() - interval '${CHECK_MINUTES} minutes'`

export const beginCheck = async (userId: string, clientId: string): Promise<boolean> => {
  const { rowCount } = await pool.query(
    `update space_connection set "checkId" = $3, "checkRequestedAt" = now(), "confirmedAt" = null
     where "userId" = $1 and "clientId" = $2 and exists (select 1 ${answering} and sc."userId" = $1 and sc."clientId" = $2)`,
    [userId, clientId, randomUUID()]
  )
  return rowCount === 1
}

export const pendingCheck = async ({ userId, spaceId, profile }: ConnectedAgent): Promise<string | null> => {
  const { rows } = await pool.query<{ checkId: string }>(`select sc."checkId" ${requested} and sc."confirmedAt" is null`, [
    userId,
    spaceId,
    profile,
  ])
  return rows[0]?.checkId ?? null
}

export const confirmCheck = async ({ userId, spaceId, profile }: ConnectedAgent, checkId: string): Promise<boolean> => {
  const { rowCount } = await pool.query(
    `update space_connection set "confirmedAt" = coalesce("confirmedAt", now())
     where profile = $3 and "checkId" = $4 and exists (select 1 ${requested})`,
    [userId, spaceId, profile, checkId]
  )
  return rowCount === 1
}
