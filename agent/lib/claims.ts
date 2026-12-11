// The claim Dev holds on a task while a turn works on it. The hand-off claims the task itself (the
// model never does), the proof is kept in the database (dev_agent_claim), and the hooks renew and
// settle it from whichever process runs the turn: a cold start or a crash never strands a claim.
import type { Board } from '@vercel/board'
import { claimDue, claimForThread, dropClaim, renewedClaim, saveClaim, type ClaimRecord } from '../../lib/dev-agent/records'
import { requireDatabase } from './db'
import { devClient } from './facts'

/** Seconds per lease: Vercel's board grants at most five minutes, and the hooks renew well before. */
export const LEASE_SECONDS = 300

export type Settlement = { readonly action: 'complete'; readonly text: string } | { readonly action: 'block'; readonly text: string; readonly kind: string } | { readonly action: 'fail'; readonly text: string }

function code(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
}

async function dev(): Promise<Board> {
  const client = await devClient()
  if (!client) throw new Error('board unavailable')
  return client
}

/** Claims the task as Dev and records the proof. Throws when it can't (someone holds it, it's not ready). */
export async function claimTask(input: { taskId: string; threadId: string; dispatchId: string | null }): Promise<ClaimRecord> {
  const db = await requireDatabase()
  const claim = await (await dev()).tasks.claim(input.taskId, { lease: LEASE_SECONDS })
  const record: ClaimRecord = {
    taskId: input.taskId,
    threadId: input.threadId,
    dispatchId: input.dispatchId,
    epoch: claim.epoch,
    token: claim.token,
    until: new Date(claim.until),
    leaseSeconds: LEASE_SECONDS,
  }
  await saveClaim(db, record)
  return record
}

/** The claim held for the thread's task, if any. */
export async function heldClaim(threadId: string): Promise<ClaimRecord | null> {
  return claimForThread(await requireDatabase(), threadId)
}

/** Renews the thread's claim when a third or less of its lease is left. Never throws. */
export async function renewClaim(threadId: string, force = false): Promise<void> {
  try {
    const db = await requireDatabase()
    const claim = await claimForThread(db, threadId)
    if (!claim || (!force && !claimDue(claim))) return
    const renewed = await (await dev()).tasks.held(claim.taskId, { epoch: claim.epoch, token: claim.token }).renew(claim.leaseSeconds)
    await renewedClaim(db, claim.taskId, new Date(renewed.until))
  } catch (error) {
    if (code(error) === 'claim_lost') {
      // Gone (settled elsewhere, or expired): settle() claims it again if it's still Dev's and ready.
      console.warn(`[dev-agent] claim on thread ${threadId} was lost`)
      return
    }
    console.warn('[dev-agent] claim renewal failed:', error instanceof Error ? error.message : error)
  }
}

async function apply(board: Board, claim: ClaimRecord, settlement: Settlement): Promise<void> {
  const held = board.tasks.held(claim.taskId, { epoch: claim.epoch, token: claim.token })
  if (settlement.action === 'complete') await held.complete(settlement.text)
  else if (settlement.action === 'block') await held.block(settlement.text, { kind: settlement.kind })
  else await held.fail(settlement.text)
}

/**
 * Settles the thread's task. A claim that lapsed while the turn worked (a long command, a cold start)
 * is taken again first: only Dev can claim a task reserved for it, so nobody else got in between.
 * Returns false when there is no task to settle.
 */
export async function settle(threadId: string, settlement: Settlement): Promise<boolean> {
  const db = await requireDatabase()
  const claim = await claimForThread(db, threadId)
  if (!claim) return false
  const board = await dev()
  try {
    await apply(board, claim, settlement)
  } catch (error) {
    if (code(error) !== 'claim_lost') throw error
    const again = await claimTask({ taskId: claim.taskId, threadId, dispatchId: claim.dispatchId })
    await apply(board, again, settlement)
    await dropClaim(db, claim.taskId, again.epoch)
    return true
  }
  await dropClaim(db, claim.taskId, claim.epoch)
  return true
}

/** Gives the task back (a delivery that never started). Never throws. */
export async function releaseClaim(claim: ClaimRecord): Promise<void> {
  try {
    await (await dev()).tasks.held(claim.taskId, { epoch: claim.epoch, token: claim.token }).release()
  } catch (error) {
    console.warn('[dev-agent] claim release failed:', error instanceof Error ? error.message : error)
  }
  try {
    await dropClaim(await requireDatabase(), claim.taskId, claim.epoch)
  } catch (error) {
    console.warn('[dev-agent] claim record cleanup failed:', error instanceof Error ? error.message : error)
  }
}
