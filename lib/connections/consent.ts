import 'server-only'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'

import { db, pool } from '@/lib/db'
import { spaceConnection } from '@/lib/db/schema'
import { isShared } from '@/lib/spaces/identity'
import { spacesOf } from '@/lib/spaces/membership'

import { MAX_PURPOSE, mayConnect } from './choice'
import { CLEARED_CHECK } from './receipt'

export const consentChoiceSchema = z
  .object({ spaceId: z.string(), purpose: z.string().trim().max(MAX_PURPOSE) })
  .refine(({ spaceId, purpose }) => !isShared(spaceId) || purpose)
export type ConsentChoice = z.infer<typeof consentChoiceSchema>

export const connectionChoice = async (userId: string, clientId: string) => {
  const [spaces, connections] = await Promise.all([
    spacesOf(pool, userId),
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
  const bound = await db
    .insert(spaceConnection)
    .values({ userId, clientId, organizationId: spaceId, purpose, enabled: space.side === 'client' || space.manager || !isShared(space) })
    .onConflictDoUpdate({
      target: [spaceConnection.userId, spaceConnection.clientId],
      set: { purpose, ...CLEARED_CHECK },
      setWhere: and(eq(spaceConnection.organizationId, spaceId), eq(spaceConnection.enabled, true)),
    })
    .returning({ organizationId: spaceConnection.organizationId })
  return bound.length > 0
}
