import 'server-only'
import { and, eq, notInArray, sql } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '@/lib/db'
import { mcpEventSubscription, oauthClient, oauthConsent, spaceConnection } from '@/lib/db/schema'
import { silenceAgents } from '@/lib/spaces/departure'
import { spacesOf } from '@/lib/spaces/membership'

import { ACTIVE_SPACE_ACCESS, mayConnect, SPACE_ACCESS } from './choice'
import type { SpaceAccess } from './choice'
import { usableConsent } from './live'
import { MCP_WRITE_SCOPE } from './scopes'

export const spaceGrantSchema = z.object({
  spaceId: z.string().min(1),
  access: z.enum(ACTIVE_SPACE_ACCESS),
})

export const consentChoiceSchema = z.object({
  spaces: z.array(spaceGrantSchema).min(1),
})

export const spaceAccessSchema = z.enum(SPACE_ACCESS)

export type SpaceGrant = z.infer<typeof spaceGrantSchema>
export type ConsentChoice = z.infer<typeof consentChoiceSchema>

export const connectionChoice = async (userId: string, clientId: string) => {
  const [spaces, existingRows] = await Promise.all([
    spacesOf(db, userId),
    db
      .select({ id: spaceConnection.organizationId, enabled: spaceConnection.enabled, access: spaceConnection.access })
      .from(spaceConnection)
      .where(and(eq(spaceConnection.userId, userId), eq(spaceConnection.clientId, clientId))),
  ])
  const existingBySpace = new Map(existingRows.map((row) => [row.id, row]))
  const connectable = spaces.filter(mayConnect).map((space) => {
    const existing = existingBySpace.get(space.id)
    const blocked = existing?.enabled === false
    return {
      ...space,
      access: blocked ? 'none' : (existing?.access ?? 'none'),
      blocked,
    }
  })
  return {
    spaces: connectable.filter(({ blocked }) => !blocked),
    blockedSpaces: connectable.filter(({ blocked }) => blocked),
  }
}

export const bindConnection = async (userId: string, clientId: string, { spaces: requested }: ConsentChoice): Promise<boolean> => {
  if (requested.length === 0) {
    return false
  }
  const uniqueIds = new Set(requested.map(({ spaceId }) => spaceId))
  if (uniqueIds.size !== requested.length) {
    return false
  }
  const { spaces } = await connectionChoice(userId, clientId)
  const allowed = new Set(spaces.map(({ id }) => id))
  if (requested.some(({ spaceId }) => !allowed.has(spaceId))) {
    return false
  }
  const selectedIds = [...uniqueIds]
  return await db.transaction(async (tx) => {
    const boundAll = await Array.fromAsync(
      requested,
      async ({ spaceId, access }) =>
        await tx
          .insert(spaceConnection)
          .values({ userId, clientId, organizationId: spaceId, access, enabled: true })
          .onConflictDoUpdate({
            target: [spaceConnection.userId, spaceConnection.clientId, spaceConnection.organizationId],
            set: { access },
            setWhere: eq(spaceConnection.enabled, true),
          })
          .returning({ organizationId: spaceConnection.organizationId })
    )
    if (boundAll.some((rows) => rows.length === 0)) {
      return false
    }
    const deselected = and(
      eq(spaceConnection.userId, userId),
      eq(spaceConnection.clientId, clientId),
      notInArray(spaceConnection.organizationId, selectedIds)
    )
    await tx.delete(spaceConnection).where(and(deselected, eq(spaceConnection.enabled, true)))
    await tx
      .update(spaceConnection)
      .set({ access: 'none' })
      .where(and(deselected, eq(spaceConnection.enabled, false)))
    return true
  })
}

export const setConnectionSpaceAccess = async (
  userId: string,
  clientId: string,
  spaceId: string,
  access: SpaceAccess
): Promise<{ ok: true } | { ok: false; error: string }> => {
  const [consents, spaces] = await Promise.all([
    db
      .select({ id: oauthConsent.id, scopes: oauthConsent.scopes })
      .from(oauthConsent)
      .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
      .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId), usableConsent)),
    spacesOf(db, userId),
  ])
  const consent = consents.at(0)
  if (!consent) {
    return { ok: false, error: 'Applicazione non autorizzata.' }
  }
  const space = spaces.find(({ id }) => id === spaceId)
  if (!space) {
    return { ok: false, error: 'Spazio non disponibile.' }
  }
  if (access === 'write' && !consent.scopes.includes(MCP_WRITE_SCOPE)) {
    return { ok: false, error: 'Questa applicazione non dispone del permesso di scrittura.' }
  }
  if (access !== 'none' && !mayConnect(space)) {
    return { ok: false, error: 'Non puoi collegare agenti in questo spazio.' }
  }

  const outcome = await db.transaction(async (tx) => {
    const match = and(
      eq(spaceConnection.userId, userId),
      eq(spaceConnection.clientId, clientId),
      eq(spaceConnection.organizationId, spaceId)
    )
    const rows = await tx
      .select({ access: spaceConnection.access, enabled: spaceConnection.enabled })
      .from(spaceConnection)
      .where(match)
      .for('update')
    const current = rows.at(0)
    if (access === 'none') {
      if (current) {
        await (current.enabled ? tx.delete(spaceConnection).where(match) : tx.update(spaceConnection).set({ access: 'none' }).where(match))
      }
      await tx
        .delete(mcpEventSubscription)
        .where(and(eq(mcpEventSubscription.consentId, consent.id), sql`${mcpEventSubscription.arguments}->>'space' = ${space.path}`))
      return { ok: true as const, silence: current !== undefined && current.access !== 'none' }
    }
    if (current && !current.enabled) {
      return { ok: false as const, error: 'Questo collegamento è stato disabilitato dal gestore dello spazio.' }
    }
    await tx
      .insert(spaceConnection)
      .values({ userId, clientId, organizationId: spaceId, access, enabled: true })
      .onConflictDoUpdate({
        target: [spaceConnection.userId, spaceConnection.clientId, spaceConnection.organizationId],
        set: { access },
        setWhere: eq(spaceConnection.enabled, true),
      })
    return { ok: true as const, silence: current?.access === 'write' && access === 'read' }
  })

  if (!outcome.ok) {
    return outcome
  }
  if (outcome.silence) {
    await silenceAgents(spaceId, [{ userId, clientId }])
  }
  return { ok: true }
}
