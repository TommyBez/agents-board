import type { Board } from '@vercel/board'
import type { ScheduleToFn } from 'eve/schedules'
import type { Delivery } from 'eve/sessions'
import { boardChannel } from '@eve/board/channel'
import type { Queryable } from '../../lib/db/queryable'
import {
  beginDelivery,
  deliveryKey,
  finishDelivery,
  MAX_ATTEMPTS,
  openDispatches,
  type ClaimRecord,
  type DeliveryAttempt,
} from '../../lib/dev-agent/records'
import { STALE_THINKING_MS } from '../../lib/dev-agent/timing'
import { freshAdminFacts, hasAdmin } from './admin'
import { boardClient, devClient } from './board'
import { claimTask, releaseClaim, ReleasedClaimError } from './claims'
import { database } from './db'
import { adminAuth, type Turn } from './session'
import { startThinking, stopThinking } from './thinking'
import { diagnosticId, observeDelivery } from './turn'
import { prepareDispatch, workContext } from './work'

const board = boardChannel()
const RECOVERY_PAGE_SIZE = 50
const RECOVERY_PAGES = 10

type WaitUntil = (task: Promise<unknown>) => void
type HandoffResult =
  | { status: 'started' }
  | { status: 'skipped' | 'unavailable'; reason: string }

async function failedAttempt(db: Queryable, record: DeliveryAttempt, stage: 'board error' | 'delivery failed', error: unknown, releasedEpoch?: number): Promise<HandoffResult> {
  const diagnostic = diagnosticId(record.id)
  console.error(`[dev-agent] ${diagnostic} ${stage}:`, error instanceof Error ? error.message : error)
  const final = record.attempts >= MAX_ATTEMPTS
  const note = stage === 'delivery failed' && error instanceof Error ? error.message.slice(0, 300) : stage
  const saved = await finishDelivery(db, record, { status: final ? 'failed' : 'pending', note, releasedEpoch })
  // Only after checking the thread and the administrator can we post a failure note.
  if (saved && final && stage === 'delivery failed') {
    try {
      await (await devClient()).reply(record.threadId, {
        text: `Non sono riuscito a iniziare il lavoro dopo ${MAX_ATTEMPTS} tentativi. Codice diagnostico: \`${diagnostic}\`. Scrivimi di nuovo per riprovare.`,
        noSync: true,
      })
    } catch (cause) {
      console.warn('[dev-agent] could not post the failure note:', cause instanceof Error ? cause.message : cause)
    }
  }
  return { status: 'unavailable', reason: stage }
}

async function start(db: Queryable, team: Board, record: DeliveryAttempt, to: ScheduleToFn, waitUntil: WaitUntil): Promise<HandoffResult> {
  const facts = await freshAdminFacts()
  if (!hasAdmin(facts)) {
    const reason = 'administrator or board identity unavailable'
    await finishDelivery(db, record, { status: 'deferred', note: reason })
    return { status: 'unavailable', reason }
  }

  let work
  try {
    work = await prepareDispatch(db, team, record, facts)
  } catch (error) {
    return failedAttempt(db, record, 'board error', error)
  }
  if (work.status === 'failed') return failedAttempt(db, record, 'delivery failed', work.error)
  if (work.status !== 'ready') {
    await finishDelivery(db, record, work)
    if (work.status === 'deferred') return { status: 'skipped', reason: 'task waiting' }
    console.warn(`[dev-agent] refused dispatch ${record.id}: ${work.note}`)
    return { status: 'skipped', reason: work.note }
  }

  let claimed: ClaimRecord | null = null
  let turn: Turn
  let delivery: Delivery
  try {
    if (work.task === 'claim') {
      claimed = await claimTask(db, await devClient(), work.root, record)
    }
    turn = {
      thread: work.root.id,
      channel: work.root.channel,
      dispatch: { id: record.id, attempt: record.attempt },
      claimEpoch: claimed?.epoch ?? null,
    }
    if (!(await startThinking(db, turn.dispatch, work.trigger.id))) {
      if (claimed) await releaseClaim(db, claimed)
      return { status: 'skipped', reason: 'dispatch withdrawn' }
    }
    // A steering request can work on the current claim. If Eve rejects just that
    // request, its delivery callback must not settle the original turn's task.
    const session = work.task === 'held' ? { ...turn, claimEpoch: work.epoch } : turn
    delivery = await to(board, { thread: turn.thread }).send(work.trigger.text, {
      auth: adminAuth(facts, session),
      idempotencyKey: deliveryKey(record),
      context: workContext(work, facts),
    })
  } catch (error) {
    await stopThinking(record)
    const releasedEpoch = claimed ? await releaseClaim(db, claimed) : error instanceof ReleasedClaimError ? error.epoch : undefined
    return failedAttempt(db, record, 'delivery failed', error, releasedEpoch)
  }

  // Once Eve has accepted the send, a failed receipt write must never release the turn's task.
  try {
    waitUntil(observeDelivery(delivery, turn))
  } catch (error) {
    console.error(`[dev-agent] could not follow delivery ${record.id}:`, error)
  }
  try {
    await finishDelivery(db, record, { status: 'delivered' })
  } catch (error) {
    console.error(`[dev-agent] could not record accepted delivery ${record.id}:`, error)
  }
  return { status: 'started' }
}

export async function deliver(to: ScheduleToFn, waitUntil: WaitUntil, id: string): Promise<HandoffResult> {
  try {
    const [db, team] = await Promise.all([database(), boardClient()])
    if (!db) return { status: 'unavailable', reason: 'DATABASE_URL is not set' }
    if (!team) return { status: 'unavailable', reason: 'board unreachable: set BOARD_URL locally (npx @vercel/board serve)' }
    const record = await beginDelivery(db, id)
    if (!record) return { status: 'skipped', reason: 'not pending' }
    return await start(db, team, record, to, waitUntil)
  } catch (error) {
    console.error(`[dev-agent] could not process dispatch ${id}:`, error instanceof Error ? error.message : error)
    return { status: 'unavailable', reason: 'dispatch unavailable' }
  }
}

export async function recoverOpenDispatches(to: ScheduleToFn, waitUntil: WaitUntil) {
  const db = await database()
  if (!db) return { tried: 0, started: 0 }
  await stopThinking({ olderThanMs: STALE_THINKING_MS })
  let tried = 0
  let started = 0
  let after: { createdAt: Date; id: string } | undefined
  for (let page = 0; page < RECOVERY_PAGES; page++) {
    const records = await openDispatches(db, { limit: RECOVERY_PAGE_SIZE, after })
    for (const record of records) {
      tried++
      if ((await deliver(to, waitUntil, record.id)).status === 'started') started++
    }
    if (records.length < RECOVERY_PAGE_SIZE) break
    after = records.at(-1)
  }
  return { tried, started }
}
