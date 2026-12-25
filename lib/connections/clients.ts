import 'server-only'
import { desc, eq } from 'drizzle-orm'

import { db } from '@/lib/db'
import { oauthClient } from '@/lib/db/schema'

import { grantedConnection } from './live'

export const getOAuthClientInfo = async (clientId: string) => {
  const [client] = await db.select({ name: oauthClient.name }).from(oauthClient).where(eq(oauthClient.clientId, clientId))
  return client ?? null
}

export const listAuthorizedClients = async (userId: string) =>
  await db
    .select({
      clientId: grantedConnection.clientId,
      name: grantedConnection.clientName,
      scopes: grantedConnection.scopes,
      authorizedAt: grantedConnection.authorizedAt,
      spaceId: grantedConnection.space.id,
      spaceName: grantedConnection.space.name,
      purpose: grantedConnection.connectionPurpose,
      enabled: grantedConnection.enabled,
      live: grantedConnection.live,
      checkRequestedAt: grantedConnection.checkRequestedAt,
      confirmedAt: grantedConnection.confirmedAt,
    })
    .from(grantedConnection)
    .where(eq(grantedConnection.userId, userId))
    .orderBy(desc(grantedConnection.authorizedAt))
