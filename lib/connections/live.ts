import type { Queryable } from '../db/queryable'
import { activeMembership, spaceColumns } from '../spaces/membership'
import type { Space } from '../spaces/model'
import { MCP_RESOURCE_URL } from './resource'
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from './scopes'

export const grantedConnections = `${activeMembership}
  join space_connection sc on sc."userId" = m."userId" and sc."organizationId" = o.id
  join "oauthClient" client on client."clientId" = sc."clientId"
  join "oauthConsent" g on g."userId" = sc."userId" and g."clientId" = sc."clientId"`

export const usableConsent = `(not coalesce(client.disabled, false) and g.scopes @> '["${MCP_READ_SCOPE}"]'::jsonb and (
  jsonb_typeof(g.resources) is distinct from 'array'
  or jsonb_array_length(g.resources) = 0
  or exists (select 1 from jsonb_array_elements_text(g.resources) r where rtrim(r, '/') = '${MCP_RESOURCE_URL}')
))`

export const isLive = `(sc.enabled and m."canConnect" and o.status = 'active' and ${usableConsent})`

export const grantsWrite = `g.scopes @> '["${MCP_WRITE_SCOPE}"]'::jsonb`

export const connectionOf = (identity: string): string =>
  `sc."userId" = ${identity}."userId" and sc."clientId" = ${identity}."clientId" and sc."organizationId" = ${identity}."organizationId"`

export const contacted = `${connectionOf('i')} and i."deletedAt" is null and i."lastSeenAt" >= g."updatedAt"`

interface Consent {
  clientName: string | null
  scopes: string[]
  consentId: string
  authorizedAt: Date
}

export type LiveConnection = Consent & { space: Space }

export const liveConnection = async (db: Queryable, userId: string, clientId: string): Promise<LiveConnection | null> => {
  const { rows } = await db.query<Space & Consent>(
    `select ${spaceColumns}, client.name as "clientName", g.scopes, g.id as "consentId", g."updatedAt" as "authorizedAt"
     ${grantedConnections} where ${isLive} and sc."userId" = $1 and sc."clientId" = $2`,
    [userId, clientId]
  )
  const granted = rows.at(0)
  if (granted === undefined) {
    return null
  }
  const { clientName, scopes, consentId, authorizedAt, ...space } = granted
  return { clientName, scopes, consentId, authorizedAt, space }
}
