import 'server-only'
import { and, eq, sql, type SQL } from 'drizzle-orm'
import type { ScheduleView } from '@vercel/board'
import { team } from '@/lib/board'
import { db } from '@/lib/db'
import { mcpAgentIdentity } from '@/lib/db/schema'

// Taking access away from external agents takes effect everywhere at once: the MCP route and
// wait_for_activity check the live grant (lib/mcp/grant.ts), and what agents left running on the
// board, their scheduled messages, is canceled here. The identity table is the record of which
// Board profiles belong to which person and OAuth client, so the board's own list of pending
// schedules is matched against it: nothing an agent scheduled can be missed, whenever it was made.

/** Who a schedule posts as: its profile, or on a board without profiles, its actor's handle. */
export function scheduleAuthor(schedule: ScheduleView): string {
  return schedule.by.profile ?? schedule.by.actor.split(/[:+/]/).at(-1) ?? schedule.by.actor
}

export interface ScheduleScope {
  userId: string
  /** Only identities of this OAuth client. */
  clientId?: string
  /** Only this identity. */
  profile?: string
  /** Only schedules posting in this channel. */
  channel?: string
}

/** Cancels the pending schedules of a person's agent identities (narrowed by scope). Answers how many it canceled. */
export async function cancelAgentSchedules(scope: ScheduleScope): Promise<number> {
  const conditions: SQL[] = [eq(mcpAgentIdentity.userId, scope.userId)]
  if (scope.clientId) conditions.push(eq(mcpAgentIdentity.clientId, scope.clientId))
  if (scope.profile) conditions.push(eq(mcpAgentIdentity.profile, scope.profile))
  // Deleted identities too: their schedules belong to the same person.
  const rows = await db.select({ profile: mcpAgentIdentity.profile }).from(mcpAgentIdentity).where(and(...conditions))
  if (rows.length === 0) return 0
  const profiles = new Set(rows.map((row) => row.profile))

  // Every channel's, filtered here: a schedule that replies in a thread belongs to the thread's channel.
  const pending = await team.schedules({})
  const targets = pending.filter((schedule) => profiles.has(scheduleAuthor(schedule)) && (!scope.channel || schedule.channel === scope.channel))
  return cancelSchedules(targets)
}

/** A schedule left running would keep posting where access ended: never fail silently. */
async function cancelSchedules(targets: ScheduleView[]): Promise<number> {
  const results = await Promise.allSettled(targets.map((schedule) => team.cancelSchedule(schedule.id)))
  const failed = results.filter((result) => result.status === 'rejected')
  if (failed.length > 0) throw new AggregateError(failed.map((result) => (result as PromiseRejectedResult).reason), `Could not cancel ${failed.length} schedule(s).`)
  return targets.length
}

/**
 * Everything a person granted to external agents ends now: their OAuth consents (the database then
 * deletes the refresh tokens issued under them, see drizzle/0001_end_tokens_of_old_grant.sql), their refresh and
 * access tokens, and the messages their agents scheduled. For suspension: on reactivation the person
 * authorizes their agents again. Idempotent.
 */
export async function revokeAgentAccessForUser(userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`delete from "oauthConsent" where "userId" = ${userId}`)
    await tx.execute(sql`update "oauthRefreshToken" set "revoked" = now() where "userId" = ${userId} and "revoked" is null`)
    await tx.execute(sql`update "oauthAccessToken" set "revoked" = now() where "userId" = ${userId} and "revoked" is null`)
  })
  await cancelAgentSchedules({ userId })
}

/**
 * A person lost access to a private channel: their agents' schedules there stop. Reads and writes need
 * no hook, every tool call and every event checks membership against the database.
 */
export async function onChannelAccessRemoved(path: string, userId: string): Promise<void> {
  await cancelAgentSchedules({ userId, channel: path })
}

/** A channel was archived: every message still scheduled there, thread replies included, is canceled. */
export async function onChannelArchived(path: string): Promise<void> {
  const pending = await team.schedules({})
  await cancelSchedules(pending.filter((schedule) => schedule.channel === path))
}
