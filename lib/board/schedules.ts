import 'server-only'
import { and, eq } from 'drizzle-orm'

import { readAccount } from '@/lib/accounts/membership'
import { DEV_PROFILE } from '@/lib/agents'
import { team } from '@/lib/board'
import { db } from '@/lib/db'
import { mcpAgentIdentity } from '@/lib/db/schema'

import { scheduleAuthor } from './actors'

export const cancelSchedules = async ({ channel, profiles }: { channel?: string; profiles?: ReadonlySet<string> }): Promise<void> => {
  if (profiles?.size === 0) {
    return
  }
  const pending = await team.schedules({})
  const targets = pending.filter(
    (schedule) => (channel === undefined || schedule.channel === channel) && (!profiles || profiles.has(scheduleAuthor(schedule)))
  )
  const results = await Promise.allSettled(targets.map(async (schedule) => await team.cancelSchedule(schedule.id)))
  const failures = results.filter((result) => result.status === 'rejected').map(({ reason }): unknown => reason)
  if (failures.length) {
    throw new AggregateError(failures, `Could not cancel ${failures.length} schedule(s).`)
  }
}

export const scheduleOwners = async (userId: string, clientId?: string): Promise<Set<string>> => {
  const rows = await db
    .select({ profile: mcpAgentIdentity.profile })
    .from(mcpAgentIdentity)
    .where(and(eq(mcpAgentIdentity.userId, userId), clientId === undefined ? undefined : eq(mcpAgentIdentity.clientId, clientId)))
  const owners = new Set(rows.map((row) => row.profile))
  const account = clientId === undefined ? await readAccount(userId) : null
  if (account?.onboarded === true) {
    owners.add(account.handle)
    if (account.isAdmin) {
      owners.add(DEV_PROFILE)
    }
  }
  return owners
}
