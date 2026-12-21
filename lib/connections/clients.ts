import 'server-only'
import { eq } from 'drizzle-orm'

import { db, pool } from '@/lib/db'
import { oauthClient } from '@/lib/db/schema'

import { grantedConnections, isLive } from './live'

export const getOAuthClientInfo = async (clientId: string) => {
  const [client] = await db.select({ name: oauthClient.name }).from(oauthClient).where(eq(oauthClient.clientId, clientId))
  return client ?? null
}

interface AuthorizedClient {
  clientId: string
  name: string | null
  scopes: string[]
  authorizedAt: Date
  spaceId: string
  spaceName: string
  purpose: string
  enabled: boolean
  live: boolean
  checkRequestedAt: Date | null
  confirmedAt: Date | null
}

export const listAuthorizedClients = async (userId: string): Promise<AuthorizedClient[]> => {
  const { rows } = await pool.query<AuthorizedClient>(
    `select sc."clientId", client.name, g.scopes, g."updatedAt" as "authorizedAt", o.id as "spaceId", o.name as "spaceName",
       sc.purpose, sc.enabled, ${isLive} as live, sc."checkRequestedAt", sc."confirmedAt"
     ${grantedConnections} where sc."userId" = $1 order by g."updatedAt" desc`,
    [userId]
  )
  return rows
}
