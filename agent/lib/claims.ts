import type { Board, MessageView } from '@vercel/board'
import type { Queryable } from '../../lib/db/queryable'
import { isDevActorId } from '../../lib/agents'
import type { AttemptRef } from '../../lib/dev-agent/records'
import { claimForThread, dropClaim, renewedClaim, replaceExpiredClaim, saveClaim, type ClaimRecord } from '../../lib/dev-agent/claim-store'
import { requireDatabase } from './db'
import { devClient } from './facts'
import type { Turn } from './identity'

// Vercel Board grants at most five minutes. Check often enough to renew in the final third.
const LEASE_SECONDS = 300
const renewalWindow = (seconds: number) => (seconds * 1000) / 3
export const LEASE_CHECK_MS = renewalWindow(LEASE_SECONDS)

export type Settlement =
  | { action: 'complete'; text: string }
  | { action: 'block'; text: string; kind: 'needs_input' | 'awaiting_approval' }
  | { action: 'fail'; text: string }

export function claimDue(claim: Pick<ClaimRecord, 'until' | 'leaseSeconds'>, now = Date.now()): boolean {
  return claim.until.getTime() - now <= renewalWindow(claim.leaseSeconds)
}

export class ReleasedClaimError extends Error {
  constructor(readonly epoch: number, cause: unknown) {
    super('Could not persist the task claim', { cause })
  }
}

export async function claimTask(db: Queryable, board: Board, root: MessageView, source: AttemptRef | ClaimRecord): Promise<ClaimRecord> {
  const task = root.task
  if (!task || !isDevActorId(task.for)) throw new Error('task no longer reserved for Dev')
  const claim = await board.tasks.claim(root.id, { lease: LEASE_SECONDS })
  const record: ClaimRecord = {
    taskId: root.id,
    threadId: root.id,
    dispatchId: 'attempt' in source ? source.id : source.dispatchId,
    epoch: claim.epoch,
    token: claim.token,
    until: new Date(claim.until),
    leaseSeconds: LEASE_SECONDS,
  }
  // Board accepts a task ID without an expected epoch. Check its receipt for an intervening change.
  if (claim.epoch !== task.epoch + 1 || claim.task.task?.for !== task.for) {
    await claim.release()
    throw new Error('task changed before it could be claimed')
  }
  let saved: boolean
  try {
    saved = 'attempt' in source
      ? await saveClaim(db, record, source.attempt)
      : await replaceExpiredClaim(db, source, record)
  } catch (error) {
    await claim.release()
    throw new ReleasedClaimError(claim.epoch, error)
  }
  if (!saved) {
    await claim.release()
    throw new Error('claim withdrawn or superseded before it could be saved')
  }
  return record
}

async function claimForTurn(turn: Turn): Promise<ClaimRecord | null> {
  if (turn.claimEpoch === null) return null
  const claim = await claimForThread(await requireDatabase(), turn.thread)
  return claim?.epoch === turn.claimEpoch ? claim : null
}

export async function renewClaim(turn: Turn): Promise<void> {
  try {
    const claim = await claimForTurn(turn)
    if (!claim || !claimDue(claim)) return
    const board = await devClient()
    const renewed = await board.tasks.held(claim.taskId, claim).renew(claim.leaseSeconds)
    await renewedClaim(await requireDatabase(), claim, new Date(renewed.until))
  } catch (error) {
    console.warn('[dev-agent] claim renewal failed:', error instanceof Error ? error.message : error)
  }
}

async function apply(board: Board, claim: ClaimRecord, settlement: Settlement): Promise<void> {
  const held = board.tasks.held(claim.taskId, claim)
  if (settlement.action === 'complete') await held.complete(settlement.text)
  else if (settlement.action === 'block') await held.block(settlement.text, { kind: settlement.kind })
  else await held.fail(settlement.text)
}

// Eve's delivery callback and turn hook can race in different processes. Board fences writes
// by epoch and token. Only a lapsed lease on the same reservation can be taken again.
export async function settleClaim(db: Queryable, board: Board, claim: ClaimRecord, settlement: Settlement): Promise<boolean> {
  let current = claim
  try {
    await apply(board, claim, settlement)
  } catch (error) {
    if (typeof error !== 'object' || !error || !('code' in error) || error.code !== 'claim_lost') throw error
    const { message: root } = await board.thread(claim.taskId, { limit: 1 })
    const task = root.task
    // A Board without a scheduler can still show an expired lease as claimed.
    const expired = task?.state === 'claimed' && task.claim && Date.parse(task.claim.until) <= Date.now()
    if (!task || task.epoch !== claim.epoch || !isDevActorId(task.for) || (task.state !== 'ready' && !expired)) {
      await dropClaim(db, claim.taskId, claim.epoch)
      return false
    }
    if ((await claimForThread(db, claim.threadId))?.token !== claim.token) return false
    current = await claimTask(db, board, root, claim)
    await apply(board, current, settlement)
  }
  await dropClaim(db, current.taskId, current.epoch)
  return true
}

export async function settle(turn: Turn, settlement: Settlement): Promise<boolean> {
  const claim = await claimForTurn(turn)
  return claim ? settleClaim(await requireDatabase(), await devClient(), claim, settlement) : false
}

export async function releaseClaim(db: Queryable, claim: ClaimRecord): Promise<number | undefined> {
  let releasedEpoch: number | undefined
  try {
    await (await devClient()).tasks.held(claim.taskId, claim).release()
    releasedEpoch = claim.epoch
  } catch (error) {
    console.warn('[dev-agent] claim release failed:', error instanceof Error ? error.message : error)
  }
  try {
    await dropClaim(db, claim.taskId, claim.epoch)
  } catch (error) {
    console.warn('[dev-agent] claim record cleanup failed:', error instanceof Error ? error.message : error)
  }
  return releasedEpoch
}
