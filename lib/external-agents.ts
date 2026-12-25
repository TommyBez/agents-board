import 'server-only'
import { and, eq } from 'drizzle-orm'

import { readAccount } from '@/lib/accounts/membership'
import { DEV_PROFILE } from '@/lib/agents'
import type { Identities } from '@/lib/agents'
import { db } from '@/lib/db'
import { mcpAgentIdentity } from '@/lib/db/schema'
import { externalIdentities } from '@/lib/recipients'

export const listExternalAgentIdentities = async (organizationId: string): Promise<Identities> =>
  await externalIdentities(db, organizationId)

export const scheduleOwners = async (userId: string, clientId?: string): Promise<Set<string>> => {
  const rows = await db
    .select({ profile: mcpAgentIdentity.profile })
    .from(mcpAgentIdentity)
    .where(and(eq(mcpAgentIdentity.userId, userId), clientId === undefined ? undefined : eq(mcpAgentIdentity.clientId, clientId)))
  const owners = new Set(rows.map((row) => row.profile))
  const account = clientId === undefined ? await readAccount(userId) : null
  if (account?.member.onboarded === true) {
    owners.add(account.member.handle)
    if (account.member.isAdmin) {
      owners.add(DEV_PROFILE)
    }
  }
  return owners
}
