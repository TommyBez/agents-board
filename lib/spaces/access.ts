import type { Queryable } from '../db/queryable'
import { INTERNAL, type Space } from './model'

const accessColumns = `o.id, o.name, o.slug as path, o.status, o.purpose, o.example, m.side,
  m.role = 'owner' as manager, m."canConnect" as "canConnect", m.reminders, m."welcomedAt" is not null as welcomed,
  (m.role = 'owner' or o."clientLeadId" is not distinct from m."userId") as contact`

const activeMembership = `from member m join organization o on o.id = m."organizationId"
  join "user" u on u.id = m."userId" and u."suspendedAt" is null`

export async function spacesFor(db: Queryable, userId: string, includeManaged = false) {
  const { rows } = await db.query<Space>(
    `select ${accessColumns} ${activeMembership}
     where m."userId" = $1 and (o.status = 'active' or ($2 and m.role = 'owner'))
     order by o.id = 'interno' desc, lower(o.name), o.id`,
    [userId, includeManaged],
  )
  return rows
}

export async function inStudio(db: Queryable, userId: string) {
  const { rows } = await db.query(`select 1 ${activeMembership} where m."userId" = $1 and o.id = 'interno' and o.status = 'active'`, [userId])
  return rows.length > 0
}

export async function spaceFor(db: Queryable, userId: string, path: string, manager = false): Promise<Space | null> {
  const { rows } = await db.query<Space>(
    `select ${accessColumns} ${activeMembership}
     where m."userId" = $1 and o.slug = $2 and o.id <> 'interno'
       and case when $3 then m.role = 'owner' else o.status = 'active' end`,
    [userId, path, manager],
  )
  return rows[0] ?? null
}

export async function connectionSpace(db: Queryable, userId: string, clientId: string): Promise<Space | null> {
  const { rows } = await db.query<Space>(
    `select ${accessColumns} ${activeMembership}
     join space_connection c on c."organizationId" = o.id and c."userId" = m."userId"
     where m."userId" = $1 and c."clientId" = $2 and c.enabled and o.status = 'active' and m."canConnect"`,
    [userId, clientId],
  )
  return rows[0] ?? null
}

export async function connectionChoice(db: Queryable, userId: string, clientId: string) {
  const [
    spaces,
    {
      rows: [prior],
    },
  ] = await Promise.all([
    spacesFor(db, userId, true),
    db.query<{ id: string; enabled: boolean; purpose: string }>(
      'select "organizationId" as id, enabled, purpose from space_connection where "userId" = $1 and "clientId" = $2',
      [userId, clientId],
    ),
  ])
  return {
    existing: prior,
    spaces: spaces.filter(
      (s) => s.canConnect && (s.status === 'active' || (s.status === 'draft' && s.manager)) && (!prior || (s.id === prior.id && prior.enabled)),
    ),
  }
}

export async function bindConnection(db: Queryable, userId: string, clientId: string, spaceId: string, purpose: string) {
  if (!spaceId || purpose.length > 120 || (spaceId !== INTERNAL && !purpose.trim())) return false
  const { rows } = await db.query(
    `insert into space_connection ("userId", "clientId", "organizationId", purpose, enabled)
      select m."userId", $2, o.id, $4, m.side = 'client' or m.role = 'owner' or o.id = 'interno'
      ${activeMembership}
      where m."userId" = $1 and o.id = $3 and m."canConnect"
        and (o.status = 'active' or (o.status = 'draft' and m.role = 'owner'))
        and not exists (select 1 from "oauthConsent" c where c."userId" = $1 and c."clientId" = $2 and $3 <> 'interno'
          and not exists (select 1 from space_connection where "clientId" = $2 and "userId" = $1))
      on conflict ("userId","clientId") do update set purpose = excluded.purpose,
        "checkId"=null, "checkRequestedAt"=null, "confirmedAt"=null
       where space_connection."organizationId" = excluded."organizationId" and space_connection.enabled
      returning "organizationId"`,
    [userId, clientId, spaceId, purpose.trim()],
  )
  return Boolean(rows.length)
}
