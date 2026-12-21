import { boardChannel } from '@eve/board/channel'
import type { Board } from '@vercel/board'
import type { ScheduleToFn } from 'eve/schedules'
import type { Delivery } from 'eve/sessions'

import type { Database } from '../../lib/db/database'
import { failureMessage } from '../../lib/db/failure'
import { beginDelivery, deliveryKey, finishDelivery, MAX_ATTEMPTS, openDispatches } from '../../lib/dev-agent/records'
import type { ClaimRecord, DeliveryAttempt } from '../../lib/dev-agent/records'
import { STALE_THINKING_MS } from '../../lib/dev-agent/timing'
import { freshAdminFacts, hasAdmin } from './admin'
import { boardClient, devClient } from './board'
import { claimTask, releaseClaim, ReleasedClaimError } from './claims'
import { database } from './db'
import { adminAuth } from './session'
import type { Turn } from './session'
import { startThinking, stopThinking } from './thinking'
import { diagnosticId, observeDelivery } from './turn'
import { prepareDispatch, workContext } from './work'

const board = boardChannel()
const RECOVERY_PAGE_SIZE = 50
const RECOVERY_PAGES = 10

type WaitUntil = (task: Promise<unknown>) => void
type HandoffResult = { status: 'started' } | { status: 'skipped' | 'unavailable'; reason: string }

const failedAttempt = async (
  db: Database,
  record: DeliveryAttempt,
  threadVerified: boolean,
  error: unknown,
  releasedEpoch?: number
): Promise<HandoffResult> => {
  const stage = threadVerified ? 'delivery failed' : 'board error'
  const diagnostic = diagnosticId(record.id)
  console.error(`[dev-agent] ${diagnostic} ${stage}:`, failureMessage(error))
  const final = record.attempts >= MAX_ATTEMPTS
  const note = threadVerified && error instanceof Error ? String(failureMessage(error)).slice(0, 300) : stage
  const saved = await finishDelivery(db, record, { status: final ? 'failed' : 'pending', note, releasedEpoch })
  if (saved && final && threadVerified) {
    try {
      const dev = await devClient()
      await dev.reply(record.threadId, {
        text: `Non sono riuscito a iniziare il lavoro dopo ${MAX_ATTEMPTS} tentativi. Codice diagnostico: \`${diagnostic}\`. Scrivimi di nuovo per riprovare.`,
        noSync: true,
      })
    } catch (error_) {
      console.warn('[dev-agent] could not post the failure note:', error_ instanceof Error ? error_.message : error_)
    }
  }
  return { status: 'unavailable', reason: stage }
}

const start = async (
  db: Database,
  team: Board,
  record: DeliveryAttempt,
  to: ScheduleToFn,
  waitUntil: WaitUntil
): Promise<HandoffResult> => {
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
    return await failedAttempt(db, record, false, error)
  }
  if (work.status === 'failed') {
    return await failedAttempt(db, record, true, work.error)
  }
  if (work.status !== 'ready') {
    await finishDelivery(db, record, work)
    if (work.status === 'deferred') {
      return { status: work.boardWillWakeIt ? 'skipped' : 'unavailable', reason: work.note }
    }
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
      if (claimed) {
        await releaseClaim(db, claimed)
      }
      return { status: 'skipped', reason: 'dispatch withdrawn' }
    }
    const session = work.task === 'held' ? { ...turn, claimEpoch: work.epoch } : turn
    delivery = await to(board, { thread: turn.thread }).send(work.trigger.text, {
      auth: adminAuth(facts, session),
      idempotencyKey: deliveryKey(record),
      context: workContext(work, facts),
    })
  } catch (error) {
    await stopThinking(record)
    const alreadyReleased = error instanceof ReleasedClaimError ? error.epoch : undefined
    const releasedEpoch = claimed ? await releaseClaim(db, claimed) : alreadyReleased
    return await failedAttempt(db, record, true, error, releasedEpoch)
  }

  try {
    waitUntil(observeDelivery(delivery, turn))
  } catch (error) {
    console.error(`[dev-agent] could not follow delivery ${record.id}:`, error)
  }
  try {
    await finishDelivery(db, record, { status: 'delivered' })
  } catch (error) {
    console.error(`[dev-agent] could not record accepted delivery ${record.id}:`, failureMessage(error))
  }
  return { status: 'started' }
}

export const deliver = async (to: ScheduleToFn, waitUntil: WaitUntil, id: string): Promise<HandoffResult> => {
  try {
    const [db, team] = await Promise.all([database(), boardClient()])
    if (!team) {
      return { status: 'unavailable', reason: 'board unreachable: set BOARD_URL locally (npx @vercel/board serve)' }
    }
    const record = await beginDelivery(db, id)
    if (!record) {
      return { status: 'skipped', reason: 'not pending' }
    }
    return await start(db, team, record, to, waitUntil)
  } catch (error) {
    console.error(`[dev-agent] could not process dispatch ${id}:`, failureMessage(error))
    return { status: 'unavailable', reason: 'dispatch unavailable' }
  }
}

const recoverPages = async (
  db: Database,
  to: ScheduleToFn,
  waitUntil: WaitUntil,
  pagesLeft: number,
  after?: { createdAt: string; id: string }
): Promise<{ tried: number; started: number }> => {
  const records = await openDispatches(db, { limit: RECOVERY_PAGE_SIZE, after })
  const results = await Array.fromAsync(records, async ({ id }) => await deliver(to, waitUntil, id))
  const tried = results.length
  const started = results.filter(({ status }) => status === 'started').length
  if (records.length < RECOVERY_PAGE_SIZE || pagesLeft === 1) {
    return { tried, started }
  }
  const later = await recoverPages(db, to, waitUntil, pagesLeft - 1, records.at(-1))
  return { tried: tried + later.tried, started: started + later.started }
}

export const recoverOpenDispatches = async (to: ScheduleToFn, waitUntil: WaitUntil) => {
  const db = await database()
  await stopThinking({ olderThanMs: STALE_THINKING_MS })
  return await recoverPages(db, to, waitUntil, RECOVERY_PAGES)
}
