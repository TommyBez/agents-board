import 'server-only'
import { and, eq } from 'drizzle-orm'
import { team } from '@/lib/board'
import { db } from '@/lib/db'
import { mcpAgentIdentity, profile } from '@/lib/db/schema'
import { scheduleAuthor } from './actors'

type ScheduleScope =
  | { channel: string }
  | { profile: string; channel?: never }
  | { userId: string; clientId?: string; channel?: string }

// Board keeps scheduled replies under their thread's channel. They survive revocation,
// and even a deleted identity still owns them, so use the full list of pending schedules.
export async function cancelSchedules(scope: ScheduleScope): Promise<void> {
  let profiles: Set<string> | undefined
  if ('profile' in scope) profiles = new Set([scope.profile])
  else if ('userId' in scope) {
    const rows = await db
      .select({ profile: mcpAgentIdentity.profile })
      .from(mcpAgentIdentity)
      .where(and(
        eq(mcpAgentIdentity.userId, scope.userId),
        scope.clientId !== undefined ? eq(mcpAgentIdentity.clientId, scope.clientId) : undefined,
      ))
    profiles = new Set(rows.map((row) => row.profile))
    // Losing the channel or the account stops human schedules too. Revoking a
    // single OAuth client must leave that person's own scheduled messages intact.
    if (scope.clientId === undefined) {
      const [person] = await db.select({ handle: profile.handle }).from(profile).where(eq(profile.userId, scope.userId))
      if (person) profiles.add(person.handle)
    }
    if (!profiles.size) return
  }

  const pending = await team.schedules({})
  const targets = pending.filter((schedule) =>
    (scope.channel === undefined || schedule.channel === scope.channel) && (!profiles || profiles.has(scheduleAuthor(schedule))),
  )
  const results = await Promise.allSettled(targets.map((schedule) => team.cancelSchedule(schedule.id)))
  const failures = results.flatMap((result) => result.status === 'rejected' ? [result.reason] : [])
  if (failures.length) throw new AggregateError(failures, `Could not cancel ${failures.length} schedule(s).`)
}
