import { activeAccountSql } from '../accounts/status'
import type { Queryable } from '../db/queryable'
import { INTERNAL } from './identity'
import type { Side } from './identity'
import type { Space } from './model'

export const activeMembership = `from member m join organization o on o.id = m."organizationId"
  join "user" u on u.id = m."userId" and ${activeAccountSql('u')}`

export const isContact = `(m.role = 'owner' or o."clientLeadId" is not distinct from m."userId")`

export const spaceColumns = `o.id, o.name, o.slug as path, o.status, o.purpose, o.example, m.side,
  m.role = 'owner' as manager, m."canConnect", m.reminders, m."welcomedAt" is not null as welcomed, ${isContact} as contact`

export const spacesOf = async (db: Queryable, userId: string): Promise<Space[]> => {
  const { rows } = await db.query<Space>(
    `select ${spaceColumns} ${activeMembership} where m."userId" = $1 order by o.id = $2 desc, lower(o.name), o.id`,
    [userId, INTERNAL]
  )
  return rows
}

export const contactOf = async (db: Queryable, organizationId: string, side: Side): Promise<string | null> => {
  const { rows } = await db.query<{ id: string }>(
    `select u.id ${activeMembership} join profile p on p."userId" = u.id
     where o.id = $1 and o.status = 'active' and m.side = $2 and ${isContact} order by m."createdAt" limit 1`,
    [organizationId, side]
  )
  return rows[0]?.id ?? null
}
