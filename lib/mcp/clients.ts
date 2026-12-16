import 'server-only'
import { and, desc, eq, exists, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { mcpAgentIdentity, oauthClient, oauthConsent, spaceConnection, organization, member } from '@/lib/db/schema'
import { MCP_RESOURCE_URL } from './resource'
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from './scopes'

export async function getOAuthClientInfo(clientId: string) {
  const [client] = await db.select({ name: oauthClient.name }).from(oauthClient).where(eq(oauthClient.clientId, clientId))
  return client ?? null
}

const bound = and(eq(spaceConnection.userId, oauthConsent.userId), eq(spaceConnection.clientId, oauthConsent.clientId))
const consentClient = eq(oauthClient.clientId, oauthConsent.clientId)

function scopes(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((scope): scope is string => typeof scope === 'string') : []
}

export function listAuthorizedClients(userId: string) {
  return db
    .select({
      clientId: oauthClient.clientId,
      name: oauthClient.name,
      scopes: sql`${oauthConsent.scopes}`.mapWith(scopes),
      authorizedAt: oauthConsent.updatedAt,
      spaceName: organization.name,
      spacePath: organization.slug,
      enabled: spaceConnection.enabled,
      available: sql<boolean>`${organization.status} = 'active' and ${spaceConnection.enabled} and not coalesce(${oauthClient.disabled},false)`,
      waitingForCheck: sql<boolean>`coalesce(${spaceConnection.checkRequestedAt} >= ${oauthConsent.updatedAt} and ${spaceConnection.checkRequestedAt} > now() - interval '10 minutes' and ${spaceConnection.confirmedAt} is null, false)`,
      checkRequestedAt: spaceConnection.checkRequestedAt,
      confirmedAt: spaceConnection.confirmedAt,
      purpose: spaceConnection.purpose,
    })
    .from(oauthConsent)
    .innerJoin(oauthClient, consentClient)
    .leftJoin(spaceConnection, bound)
    .leftJoin(organization, eq(organization.id, spaceConnection.organizationId))
    .where(eq(oauthConsent.userId, userId))
    .orderBy(desc(oauthConsent.updatedAt))
}

export const boardGrants = db
  .select({
    consentId: oauthConsent.id,
    organizationId: spaceConnection.organizationId,
    userId: oauthConsent.userId,
    clientId: oauthConsent.clientId,
    clientName: oauthClient.name,
    scopes: oauthConsent.scopes,
    updatedAt: oauthConsent.updatedAt,
  })
  .from(oauthConsent)
  .innerJoin(oauthClient, consentClient)
  .innerJoin(spaceConnection, bound)
  .innerJoin(organization, eq(organization.id, spaceConnection.organizationId))
  .innerJoin(member, and(eq(member.organizationId, organization.id), eq(member.userId, oauthConsent.userId)))
  .where(
    sql`
    ${spaceConnection.enabled} and ${member.canConnect} and ${organization.status} = 'active'
    and not coalesce(${oauthClient.disabled}, false)
    and ${oauthConsent.scopes} @> jsonb_build_array(${MCP_READ_SCOPE}::text)
    and (
      jsonb_typeof(${oauthConsent.resources}) is distinct from 'array'
      or jsonb_array_length(${oauthConsent.resources}) = 0
      or exists (select 1 from jsonb_array_elements_text(${oauthConsent.resources}) r where rtrim(r, '/') = ${MCP_RESOURCE_URL})
    )
  `,
  )
  .as('board_grant')

function hasGrant(write = false) {
  return exists(
    db
      .select({ one: sql`1` })
      .from(boardGrants)
      .where(
        and(
          eq(boardGrants.userId, mcpAgentIdentity.userId),
          eq(boardGrants.organizationId, mcpAgentIdentity.organizationId),
          write ? sql`${boardGrants.scopes} @> jsonb_build_array(${MCP_WRITE_SCOPE}::text)` : undefined,
          eq(boardGrants.clientId, mcpAgentIdentity.clientId),
        ),
      ),
  )
}

export const identityHasGrant = hasGrant()
export const identityCanWrite = hasGrant(true)

export async function boardGrant(userId: string, clientId: string) {
  const [grant] = await db
    .select()
    .from(boardGrants)
    .where(and(eq(boardGrants.userId, userId), eq(boardGrants.clientId, clientId)))
  return grant && { ...grant, scopes: scopes(grant.scopes) }
}
