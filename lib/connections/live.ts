import { and, desc, eq, sql } from 'drizzle-orm'
import { QueryBuilder } from 'drizzle-orm/pg-core'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'

import type { Database } from '../db/database'
import { mcpAgentIdentity, oauthClient, oauthConsent, spaceConnection } from '../db/schema'
import { INTERNAL } from '../spaces/identity'
import { activeMembership, spaceColumns } from '../spaces/membership'
import type { Space } from '../spaces/model'
import { MCP_RESOURCE_URL } from './resource'
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from './scopes'

const grants = (scope: string) => sql<boolean>`${oauthConsent.scopes} @> ${JSON.stringify([scope])}::jsonb`

export const usableConsent = sql<boolean>`(not coalesce(${oauthClient.disabled}, false) and ${grants(MCP_READ_SCOPE)} and (
  jsonb_typeof(${oauthConsent.resources}) is distinct from 'array'
  or jsonb_array_length(${oauthConsent.resources}) = 0
  or exists (select 1 from jsonb_array_elements_text(${oauthConsent.resources}) resource where rtrim(resource, '/') = ${MCP_RESOURCE_URL})
))`

export const grantsWrite = grants(MCP_WRITE_SCOPE)

export const connectionClient = eq(oauthClient.clientId, spaceConnection.clientId)
export const connectionConsent = and(eq(oauthConsent.userId, spaceConnection.userId), eq(oauthConsent.clientId, spaceConnection.clientId))

export const grantedConnection = new QueryBuilder()
  .select({
    space: spaceColumns,
    userId: spaceConnection.userId,
    clientId: spaceConnection.clientId,
    organizationId: spaceConnection.organizationId,
    access: spaceConnection.access,
    connectionEnabled: spaceConnection.enabled,
    clientName: sql<string | null>`${oauthClient.name}`.as('clientName'),
    consentId: sql<string>`${oauthConsent.id}`.as('consentId'),
    scopes: oauthConsent.scopes,
    authorizedAt: oauthConsent.updatedAt,
    canWrite: sql<boolean>`(${spaceConnection.access} = 'write' and ${grantsWrite})`.as('canWrite'),
    live: sql<boolean>`(${spaceConnection.enabled} and ${spaceConnection.access} <> 'none' and ${activeMembership.canConnect} and ${activeMembership.status} = 'active' and ${usableConsent})`.as(
      'live'
    ),
  })
  .from(activeMembership)
  .innerJoin(
    spaceConnection,
    and(eq(spaceConnection.userId, activeMembership.userId), eq(spaceConnection.organizationId, activeMembership.id))
  )
  .innerJoin(oauthClient, connectionClient)
  .innerJoin(oauthConsent, connectionConsent)
  .as('granted_connection')

interface ConnectionColumns {
  userId: AnyPgColumn
  clientId: AnyPgColumn
  organizationId: AnyPgColumn
}

export const identityUses = ({ userId, clientId, organizationId }: ConnectionColumns) =>
  and(eq(userId, mcpAgentIdentity.userId), eq(clientId, mcpAgentIdentity.clientId), eq(organizationId, mcpAgentIdentity.organizationId))

export const contacted = (connection: ConnectionColumns & { authorizedAt: AnyPgColumn }) =>
  sql<boolean>`(${identityUses(connection)} and ${mcpAgentIdentity.deletedAt} is null and ${mcpAgentIdentity.lastSeenAt} >= ${connection.authorizedAt})`

export interface LiveSpaceGrant {
  space: Space
  canWrite: boolean
}

export interface LiveConnection {
  clientName: string | null
  scopes: string[]
  consentId: string
  authorizedAt: Date
  spaces: LiveSpaceGrant[]
}

export const liveConnection = async (db: Database, userId: string, clientId: string): Promise<LiveConnection | null> => {
  const { clientName, scopes, consentId, authorizedAt, space, canWrite } = grantedConnection
  const rows = await db
    .select({ clientName, scopes, consentId, authorizedAt, space, canWrite })
    .from(grantedConnection)
    .where(and(grantedConnection.live, eq(grantedConnection.userId, userId), eq(grantedConnection.clientId, clientId)))
    .orderBy(
      desc(eq(grantedConnection.organizationId, INTERNAL)),
      sql`lower(${grantedConnection.space.name})`,
      grantedConnection.organizationId
    )
  const first = rows.at(0)
  if (!first) {
    return null
  }
  return {
    clientName: first.clientName,
    scopes: first.scopes,
    consentId: first.consentId,
    authorizedAt: first.authorizedAt,
    spaces: rows.map((row) => ({ space: row.space, canWrite: row.canWrite })),
  }
}
