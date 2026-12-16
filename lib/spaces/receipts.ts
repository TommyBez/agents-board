import 'server-only'
import { randomUUID } from 'node:crypto'
import { pool } from '@/lib/db'
import type { Caller } from '@/lib/mcp/context'
import { ToolError } from '@/lib/mcp/errors'

const activeConnection = `from "oauthConsent" g
  join "oauthClient" client on client."clientId"=g."clientId" and not coalesce(client.disabled,false)
  join "user" u on u.id=g."userId" and u."suspendedAt" is null
  join member m on m."userId"=u.id and m."canConnect"
  join organization o on o.id=m."organizationId" and o.status='active' and o.id<>'interno'
  join mcp_agent_identity i on i."userId"=u.id and i."clientId"=client."clientId" and i."organizationId"=o.id
    and i."deletedAt" is null and i."lastSeenAt">=g."updatedAt"
  where g."userId"=sc."userId" and g."clientId"=sc."clientId" and sc.enabled and sc.profile=i.profile
    and sc."organizationId"=o.id and g.scopes @> '["board:read"]'::jsonb`

export async function beginCheck(userId: string, clientId: string) {
  const result = await pool.query(
    `update space_connection sc set "checkId"=$3,"checkRequestedAt"=now(),"confirmedAt"=null
    ${activeConnection} and sc."userId"=$1 and sc."clientId"=$2`,
    [userId, clientId, randomUUID()],
  )
  return result.rowCount === 1
}

const requested = `and sc."userId"=$1 and sc."organizationId"=$2 and sc.profile=$3 and sc."checkId" is not null
  and sc."checkRequestedAt">=g."updatedAt" and sc."checkRequestedAt">now()-interval '10 minutes'`

export async function pendingCheck(caller: Caller) {
  if (!caller.space) return
  const {
    rows: [check],
  } = await pool.query<{ checkId: string }>(
    `select sc."checkId" from space_connection sc
    where sc."confirmedAt" is null and exists (select 1 ${activeConnection} ${requested})`,
    [caller.member.userId, caller.space.id, caller.identity.profile],
  )
  if (check)
    return {
      checkId: check.checkId,
      instruction:
        'The person who connected you requested a receipt. Call confirm_receipt with this checkId within 10 minutes. No posting or task handling.',
    }
}

export async function confirmReceipt(caller: Caller, checkId: string) {
  if (caller.space) {
    const result = await pool.query(
      `update space_connection sc set "confirmedAt"=coalesce(sc."confirmedAt",now())
      ${activeConnection} ${requested} and sc."checkId"=$4`,
      [caller.member.userId, caller.space.id, caller.identity.profile, checkId],
    )
    if (result.rowCount === 1) return { confirmed: true }
  }
  throw new ToolError('invalid_request', 'There is no matching, unexpired check for this connection. Use whoami.')
}
