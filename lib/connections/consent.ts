import 'server-only'
import { and, desc, eq } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '@/lib/db'
import { oauthClient, spaceConnection } from '@/lib/db/schema'
import { spacesOf } from '@/lib/spaces/membership'
import { isShared, MAX_AGENT_PURPOSE, mayConnect } from '@/lib/spaces/model'

import { connectionClient, grantedConnection } from './live'
import { CLEARED_CHECK } from './receipt'

export const consentChoiceSchema = z
  .object({ spaceId: z.string(), purpose: z.string().trim().max(MAX_AGENT_PURPOSE) })
  .refine(({ spaceId, purpose }) => !isShared(spaceId) || purpose)
export type ConsentChoice = z.infer<typeof consentChoiceSchema>

export const clientName = (name: string | null | undefined): string => (name ?? '').trim() || 'Applicazione senza nome'

export const listAuthorizedClients = async (userId: string) =>
  await db.select().from(grantedConnection).where(eq(grantedConnection.userId, userId)).orderBy(desc(grantedConnection.authorizedAt))

export const connectionChoice = async (userId: string, clientId: string) => {
  const { organizationId: id, enabled, purpose } = spaceConnection
  const [spaces, clients] = await Promise.all([
    spacesOf(db, userId),
    db
      .select({ name: oauthClient.name, existing: { id, enabled, purpose } })
      .from(oauthClient)
      .leftJoin(spaceConnection, and(connectionClient, eq(spaceConnection.userId, userId)))
      .where(eq(oauthClient.clientId, clientId)),
  ])
  const client = clients.at(0)
  const existing = client?.existing
  return { client, spaces: spaces.filter((s) => mayConnect(s) && (!existing || (s.id === existing.id && existing.enabled))) }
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
