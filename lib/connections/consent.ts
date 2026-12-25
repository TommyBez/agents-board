import 'server-only'
import { and, desc, eq } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '@/lib/db'
import { oauthClient, spaceConnection } from '@/lib/db/schema'
import { spacesOf } from '@/lib/spaces/membership'
import { isShared } from '@/lib/spaces/model'

import { MAX_PURPOSE, mayConnect } from './choice'
import { grantedConnection } from './live'
import { CLEARED_CHECK } from './receipt'

export const consentChoiceSchema = z
  .object({ spaceId: z.string(), purpose: z.string().trim().max(MAX_PURPOSE) })
  .refine(({ spaceId, purpose }) => !isShared(spaceId) || purpose)
export type ConsentChoice = z.infer<typeof consentChoiceSchema>

export const getOAuthClientInfo = async (clientId: string) => {
  const [client] = await db.select({ name: oauthClient.name }).from(oauthClient).where(eq(oauthClient.clientId, clientId))
  return client ?? null
}

export const listAuthorizedClients = async (userId: string) =>
  await db.select().from(grantedConnection).where(eq(grantedConnection.userId, userId)).orderBy(desc(grantedConnection.authorizedAt))

export const connectionChoice = async (userId: string, clientId: string) => {
  const [spaces, connections] = await Promise.all([
    spacesOf(db, userId),
    db
      .select({ id: spaceConnection.organizationId, enabled: spaceConnection.enabled, purpose: spaceConnection.purpose })
      .from(spaceConnection)
      .where(and(eq(spaceConnection.userId, userId), eq(spaceConnection.clientId, clientId))),
  ])
  const existing = connections.at(0)
  return { existing, spaces: spaces.filter((s) => mayConnect(s) && (existing === undefined || (s.id === existing.id && existing.enabled))) }
}

export const bindConnection = async (userId: string, clientId: string, { spaceId, purpose }: ConsentChoice): Promise<boolean> => {
  const { spaces } = await connectionChoice(userId, clientId)
  const space = spaces.find(({ id }) => id === spaceId)
  if (!space) {
    return false
  }
  const { rowCount } = await db
    .insert(spaceConnection)
    .values({ userId, clientId, organizationId: spaceId, purpose, enabled: space.side === 'client' || space.manager || !isShared(space) })
    .onConflictDoUpdate({
      target: [spaceConnection.userId, spaceConnection.clientId],
      set: { purpose, ...CLEARED_CHECK },
      setWhere: and(eq(spaceConnection.organizationId, spaceId), eq(spaceConnection.enabled, true)),
    })
  return rowCount === 1
}
