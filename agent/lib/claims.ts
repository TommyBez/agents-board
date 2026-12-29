import type { Board, MessageView } from '@vercel/board'

import { isDevActorId } from '../../lib/agents'
import { boardPrincipal, sameActor } from '../../lib/board/connection'
import { asBoardError } from '../../lib/board/errors'
import { readableChannel } from '../../lib/channels/visibility'
import type { Database } from '../../lib/db/database'
import { databaseFailure, failureMessage } from '../../lib/db/failure'
import { claimForTask, dropClaim, renewedClaim, replaceExpiredClaim, saveClaim } from '../../lib/dev-agent/records'
import type { AttemptRef, ClaimRecord } from '../../lib/dev-agent/records'
import { LEASE_CHECK_MS } from '../../lib/dev-agent/timing'
import { MAX_LEASE_SECONDS } from '../../lib/tasks/limits'
import { currentTask } from '../../lib/tasks/state'
import type { AWAITING_APPROVAL } from '../../lib/tasks/state'
import { ANSWERER_LABEL } from '../../lib/tasks/stops'
import { devClient } from './board'
import { database } from './db'
import { withMentions } from './recipients'
import type { Turn } from './session'

export type Settlement =
  | { action: 'complete'; text: string }
  | { action: 'block'; text: string; kind: 'needs_input' | typeof AWAITING_APPROVAL }
  | { action: 'fail'; text: string }
  | { action: 'release' }

export const claimDue = (claim: Pick<ClaimRecord, 'until'>, now = Date.now()): boolean => claim.until.getTime() - now <= LEASE_CHECK_MS

export class ReleasedClaimError extends Error {
  readonly epoch: number

  constructor(epoch: number, cause: unknown) {
    super('Could not persist the task claim', { cause })
    this.name = 'ReleasedClaimError'
    this.epoch = epoch
  }
}

const takeClaim = async (board: Board, root: MessageView, save: (record: ClaimRecord) => Promise<boolean>): Promise<ClaimRecord> => {
  const { task } = root
  if (!task || !isDevActorId(task.for)) {
    throw new Error('task no longer reserved for Dev')
  }
  const claim = await board.tasks.claim(root.id, { lease: MAX_LEASE_SECONDS })
  if (claim.epoch !== task.epoch + 1 || !sameActor(claim.task.task?.for, task.for)) {
    await claim.release()
    throw new Error('task changed before it could be claimed')
  }
  const record: ClaimRecord = {
    taskId: root.id,
    epoch: claim.epoch,
    token: claim.token,
    until: new Date(claim.until),
  }
  if (record.until.getTime() <= Date.now()) {
    throw new ReleasedClaimError(claim.epoch, new Error('the lease ended before Board answered'))
  }
  let saved: boolean
  try {
    saved = await save(record)
  } catch (error) {
    await claim.release()
    throw new ReleasedClaimError(claim.epoch, databaseFailure(error))
  }
  if (!saved) {
    await claim.release()
    throw new Error('claim withdrawn or superseded before it could be saved')
  }
  return record
}

export const claimTask = async (db: Database, board: Board, root: MessageView, attempt: AttemptRef): Promise<ClaimRecord> =>
  await takeClaim(board, root, async (record) => await saveClaim(db, record, attempt))

export const claimForTurn = async (turn: Turn): Promise<ClaimRecord | null> => {
  if (turn.claimEpoch === null) {
    return null
  }
  const claim = await claimForTask(await database(), turn.thread)
  return claim?.epoch === turn.claimEpoch ? claim : null
}

export const renewClaim = async (turn: Turn): Promise<void> => {
  try {
    const claim = await claimForTurn(turn)
    if (!claim || !claimDue(claim)) {
      return
    }
    const board = await devClient()
    const renewed = await board.tasks.held(claim.taskId, claim).renew(MAX_LEASE_SECONDS)
    await renewedClaim(await database(), claim, new Date(renewed.until))
  } catch (error) {
    console.warn('[dev-agent] claim renewal failed:', failureMessage(error))
  }
}

const apply = async (board: Board, claim: ClaimRecord, settlement: Settlement): Promise<void> => {
  const held = board.tasks.held(claim.taskId, claim)
  if (settlement.action === 'complete') {
    await held.complete(settlement.text)
  } else if (settlement.action === 'block') {
    await held.block(settlement.text, { kind: settlement.kind })
  } else if (settlement.action === 'fail') {
    await held.fail(settlement.text)
  } else {
    await held.release()
  }
}

export const settleClaim = async (db: Database, board: Board, claim: ClaimRecord, settlement: Settlement): Promise<boolean> => {
  let current = claim
  try {
    await apply(board, claim, settlement)
  } catch (error) {
    if (asBoardError(error)?.code !== 'claim_lost') {
      throw error
    }
    if (settlement.action === 'release') {
      await dropClaim(db, claim.taskId, claim.epoch)
      return false
    }
    const { message } = await board.thread(claim.taskId, { limit: 1 })
    const root = currentTask(message)
    const { task } = root
    if (!task || task.epoch !== claim.epoch || !isDevActorId(task.for) || task.state !== 'ready') {
      await dropClaim(db, claim.taskId, claim.epoch)
      return false
    }
    const recorded = await claimForTask(db, claim.taskId)
    if (recorded?.token !== claim.token) {
      return false
    }
    current = await takeClaim(board, root, async (record) => await replaceExpiredClaim(db, claim, record))
    await apply(board, current, settlement)
  }
  await dropClaim(db, current.taskId, current.epoch)
  return true
}

export const settle = async (turn: Turn, settlement: Settlement): Promise<boolean> => {
  const claim = await claimForTurn(turn)
  return claim ? await settleClaim(await database(), await devClient(), claim, settlement) : false
}

const tellAnswerer = async (step: string, tell: () => Promise<unknown>): Promise<void> => {
  try {
    await tell()
  } catch (error) {
    console.warn(`[dev-agent] question ${step} failed:`, failureMessage(error))
  }
}

export const askQuestion = async (turn: Turn, question: string): Promise<boolean> => {
  const claim = await claimForTurn(turn)
  if (!claim) {
    return false
  }
  const { giver } = turn
  const [db, dev] = await Promise.all([database(), devClient()])
  await tellAnswerer('label', async () => await dev.label(turn.thread, { set: { [ANSWERER_LABEL]: giver.handle } }))
  if (!(await settleClaim(db, dev, claim, { action: 'block', kind: 'needs_input', text: question }))) {
    return false
  }
  await tellAnswerer('message', async () => {
    const channel = await readableChannel(db, turn.channel, giver.userId, {})
    if (channel) {
      const text = await withMentions({ principal: await boardPrincipal(dev) }, channel, `@${giver.handle} ${question}`)
      await dev.reply(turn.thread, { text, noSync: true })
    }
  })
  return true
}

export const releaseClaim = async (db: Database, claim: ClaimRecord): Promise<number | undefined> => {
  let releasedEpoch: number | undefined
  try {
    const board = await devClient()
    await board.tasks.held(claim.taskId, claim).release()
    releasedEpoch = claim.epoch
  } catch (error) {
    console.warn('[dev-agent] claim release failed:', failureMessage(error))
  }
  try {
    await dropClaim(db, claim.taskId, claim.epoch)
  } catch (error) {
    console.warn('[dev-agent] claim record cleanup failed:', failureMessage(error))
  }
  return releasedEpoch
}
