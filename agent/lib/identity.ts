import type { MessageView } from '@vercel/board'
import { DEV_PROFILE } from '../../lib/agents'
import { isProfileAuthor } from '../../lib/board/connection'
import { devActor, ownsTaskInstructions } from '../../lib/dev-agent/authority'
import type { AttemptRef } from '../../lib/dev-agent/records'

const HANDOFF_AUTHENTICATOR = 'bacheca'

interface BoardAuthor {
  readonly principal: string
  readonly profile: string | null
}

export interface CallerLike {
  readonly authenticator: string
  readonly principalId: string
  readonly attributes: Readonly<Record<string, string | readonly string[]>>
}

export interface AdminFacts {
  readonly adminUserId: string | null
  readonly adminHandle: string | null
  readonly appPrincipal: string | null
}

export type ActiveAdmin = { [K in keyof AdminFacts]: string }

export function hasAdmin(facts: AdminFacts): facts is ActiveAdmin {
  return Boolean(facts.adminUserId && facts.adminHandle && facts.appPrincipal)
}

function same(a: string | null | undefined, b: string | null | undefined): boolean {
  return typeof a === 'string' && typeof b === 'string' && a.length > 0 && a.toLowerCase() === b.toLowerCase()
}

function adminActorId(facts: ActiveAdmin): string {
  return `${facts.appPrincipal}+${facts.adminHandle}`
}

// A matching handle on another deployment or on a synced platform is a different author.
export function isAdminAuthor(author: BoardAuthor, facts: AdminFacts): boolean {
  return isProfileAuthor(author, facts.appPrincipal, facts.adminHandle)
}

export function isDevAuthor(author: BoardAuthor, facts: AdminFacts): boolean {
  return isProfileAuthor(author, facts.appPrincipal, DEV_PROFILE)
}

export function devTaskOf(root: Pick<MessageView, 'task' | 'by'>, facts: ActiveAdmin) {
  const task = root.task
  if (!task || !same(task.for, devActor(facts.appPrincipal))) return null
  return ownsTaskInstructions(root, facts.appPrincipal, facts.adminHandle) ? task : null
}

// Approval may resume the task under a new lease. Board may still report "claimed"
// after expiry, or retain an old holder when the reservation changes.
export function mayPublishFrom(root: Pick<MessageView, 'task' | 'by' | 'deleted'>, facts: ActiveAdmin, now = Date.now()): boolean {
  if (root.deleted) return false
  if (!root.task) return true
  const task = devTaskOf(root, facts)
  return task?.state === 'claimed' && !!task.claim && same(task.claim.actor, task.for) && Date.parse(task.claim.until) > now
}

export function isAdminCaller(caller: CallerLike | null | undefined, facts: AdminFacts): facts is ActiveAdmin {
  if (caller?.authenticator !== HANDOFF_AUTHENTICATOR || !hasAdmin(facts)) return false
  const { role, handle, userId } = caller.attributes
  return (
    role === 'admin' &&
    typeof handle === 'string' && same(handle, facts.adminHandle) &&
    typeof userId === 'string' && same(userId, facts.adminUserId) &&
    same(caller.principalId, adminActorId(facts))
  )
}

export interface Turn {
  thread: string
  channel: string
  dispatch: AttemptRef
  claimEpoch: number | null
}

// Only the claim epoch travels with the session. The Board proof stays in Postgres.
export function adminAuth(facts: ActiveAdmin, turn: Turn) {
  return {
    authenticator: HANDOFF_AUTHENTICATOR,
    issuer: HANDOFF_AUTHENTICATOR,
    principalType: 'user',
    principalId: adminActorId(facts),
    subject: facts.adminHandle,
    attributes: {
      role: 'admin',
      handle: facts.adminHandle,
      userId: facts.adminUserId,
      dispatch: turn.dispatch.id,
      attempt: turn.dispatch.attempt,
      channel: turn.channel,
      thread: turn.thread,
      ...(turn.claimEpoch === null ? {} : { claimEpoch: String(turn.claimEpoch) }),
    },
  } as const
}

export function authorizedTurn(caller: CallerLike | null | undefined): Turn | null {
  if (caller?.authenticator !== HANDOFF_AUTHENTICATOR) return null
  const { thread, channel, dispatch, attempt, claimEpoch } = caller.attributes
  if (typeof thread !== 'string' || !thread || typeof channel !== 'string' || !channel) return null
  if (typeof dispatch !== 'string' || !dispatch || typeof attempt !== 'string' || !attempt) return null
  const epoch = typeof claimEpoch === 'string' ? Number(claimEpoch) : null
  if (claimEpoch !== undefined && (!epoch || epoch < 1 || !Number.isSafeInteger(epoch))) return null
  return { thread, channel, dispatch: { id: dispatch, attempt }, claimEpoch: epoch }
}
