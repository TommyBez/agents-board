import 'server-only'
import { and, desc, eq, ne, or, sql } from 'drizzle-orm'

import { db } from '@/lib/db'
import { oauthClient, oauthConsent, spaceConnection } from '@/lib/db/schema'
import { INTERNAL } from '@/lib/spaces/identity'
import { activeMembership } from '@/lib/spaces/membership'
import type { SpaceStatus } from '@/lib/spaces/model'

import type { SpaceAccess } from './choice'
import { usableConsent } from './live'
import { MCP_WRITE_SCOPE } from './scopes'

export const getOAuthClientInfo = async (clientId: string) => {
  const [client] = await db.select({ name: oauthClient.name }).from(oauthClient).where(eq(oauthClient.clientId, clientId))
  return client ?? null
}

export interface AuthorizedClientSpace {
  spaceId: string
  spaceName: string
  spacePath: string
  spaceStatus: SpaceStatus
  spaceCanConnect: boolean
  access: SpaceAccess
  enabled: boolean
  canWrite: boolean
  live: boolean
}

export interface AuthorizedClient {
  clientId: string
  name: string | null
  scopes: string[]
  canGrantWrite: boolean
  authorizedAt: Date
  spaces: AuthorizedClientSpace[]
}

export const listAuthorizedClients = async (userId: string): Promise<AuthorizedClient[]> => {
  const [consents, rows] = await Promise.all([
    db
      .select({
        clientId: oauthConsent.clientId,
        name: oauthClient.name,
        scopes: oauthConsent.scopes,
        authorizedAt: oauthConsent.updatedAt,
      })
      .from(oauthConsent)
      .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
      .where(and(eq(oauthConsent.userId, userId), usableConsent))
      .orderBy(desc(oauthConsent.updatedAt)),
    db
      .select({
        clientId: spaceConnection.clientId,
        spaceId: activeMembership.id,
        spaceName: activeMembership.name,
        spacePath: activeMembership.path,
        spaceStatus: activeMembership.status,
        spaceCanConnect: activeMembership.canConnect,
        access: spaceConnection.access,
        enabled: spaceConnection.enabled,
      })
      .from(spaceConnection)
      .innerJoin(
        activeMembership,
        and(eq(activeMembership.userId, spaceConnection.userId), eq(activeMembership.id, spaceConnection.organizationId))
      )
      .where(and(eq(spaceConnection.userId, userId), or(ne(spaceConnection.access, 'none'), eq(spaceConnection.enabled, false))))
      .orderBy(desc(eq(activeMembership.id, INTERNAL)), sql`lower(${activeMembership.name})`, activeMembership.id),
  ])

  const spacesByClient = new Map<string, typeof rows>()
  for (const row of rows) {
    const list = spacesByClient.get(row.clientId)
    if (list) {
      list.push(row)
    } else {
      spacesByClient.set(row.clientId, [row])
    }
  }

  return consents.map((consent) => {
    const canGrantWrite = consent.scopes.includes(MCP_WRITE_SCOPE)
    const clientSpaces = (spacesByClient.get(consent.clientId) ?? []).map((row): AuthorizedClientSpace => ({
      spaceId: row.spaceId,
      spaceName: row.spaceName,
      spacePath: row.spacePath,
      spaceStatus: row.spaceStatus,
      spaceCanConnect: row.spaceCanConnect,
      access: row.access,
      enabled: row.enabled,
      canWrite: row.access === 'write' && canGrantWrite,
      live: row.enabled && row.access !== 'none' && row.spaceCanConnect && row.spaceStatus === 'active',
    }))
    return {
      clientId: consent.clientId,
      name: consent.name,
      scopes: consent.scopes,
      canGrantWrite,
      authorizedAt: consent.authorizedAt,
      spaces: clientSpaces,
    }
  })
}
