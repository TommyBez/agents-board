import { boardChannel } from '@eve/board/channel'
import type { Board } from '@vercel/board'
import type { ScheduleToFn } from 'eve/schedules'

import { boardPrincipal } from '../../lib/board/connection'
import type { Database } from '../../lib/db/database'
import { failureMessage } from '../../lib/db/failure'
import { beginDelivery, deliveryKey, finishDelivery, isCurrentAttempt, MAX_ATTEMPTS, openDispatches } from '../../lib/dev-agent/records'
import type { ClaimRecord, DeliveryAttempt } from '../../lib/dev-agent/records'
import { boardClient, devClient } from './board'
import { claimTask, releaseClaim, ReleasedClaimError } from './claims'
import { database } from './db'
import { giverAuth } from './session'
import type { Turn } from './session'
import { diagnosticId } from './turn'
import { prepareDispatch, workContext } from './work'

const board = boardChannel()
const RECOVERY_PAGE_SIZE = 50
const RECOVERY_PAGES = 10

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

const boardIdentity = async (team: Board): Promise<string | null> => {
  try {
    return await boardPrincipal(team)
  } catch (error) {
    console.error('[dev-agent] board identity lookup failed:', failureMessage(error))
    return null
  }
}

const start = async (db: Database, team: Board, record: DeliveryAttempt, to: ScheduleToFn): Promise<HandoffResult> => {
  const principal = await boardIdentity(team)
  if (principal === null) {
    const reason = 'board identity unavailable'
    await finishDelivery(db, record, { status: 'deferred', note: reason })
    return { status: 'unavailable', reason }
  }

  let work
  try {
    work = await prepareDispatch(db, team, record)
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
  try {
    if (work.task === 'claim') {
      claimed = await claimTask(db, await devClient(), work.root, record)
    }
    turn = {
      giver: work.giver,
      thread: work.root.id,
      channel: work.place.path,
      dispatch: { id: record.id, attempt: record.attempt },
      claimEpoch: claimed?.epoch ?? null,
    }
    if (!(await isCurrentAttempt(db, turn.dispatch))) {
      if (claimed) {
        await releaseClaim(db, claimed)
      }
      return { status: 'skipped', reason: 'dispatch withdrawn' }
    }
    const session = work.task === 'held' ? { ...turn, claimEpoch: work.epoch } : turn
    await to(board, { thread: turn.thread }).send(work.trigger.text, {
      auth: giverAuth(principal, session),
      idempotencyKey: deliveryKey(record),
      context: workContext(work),
    })
  } catch (error) {
    const alreadyReleased = error instanceof ReleasedClaimError ? error.epoch : undefined
    const releasedEpoch = claimed ? await releaseClaim(db, claimed) : alreadyReleased
    return await failedAttempt(db, record, true, error, releasedEpoch)
  }

  try {
    await finishDelivery(db, record, { status: 'delivered' })
  } catch (error) {
    console.error(`[dev-agent] could not record accepted delivery ${record.id}:`, failureMessage(error))
  }
  return { status: 'started' }
}

export const deliver = async (to: ScheduleToFn, id: string): Promise<HandoffResult> => {
  try {
    const [db, team] = await Promise.all([database(), boardClient()])
    if (!team) {
      return { status: 'unavailable', reason: 'board unreachable: set BOARD_URL locally (npx @vercel/board serve)' }
    }
    const record = await beginDelivery(db, id)
    if (!record) {
      return { status: 'skipped', reason: 'not pending' }
    }
    return await start(db, team, record, to)
  } catch (error) {
    console.error(`[dev-agent] could not process dispatch ${id}:`, failureMessage(error))
    return { status: 'unavailable', reason: 'dispatch unavailable' }
  }
}

const recoverPages = async (
  db: Database,
  to: ScheduleToFn,
  pagesLeft: number,
  after?: { createdAt: string; id: string }
): Promise<{ tried: number; started: number }> => {
  const records = await openDispatches(db, { limit: RECOVERY_PAGE_SIZE, after })
  const results = await Array.fromAsync(records, async ({ id }) => await deliver(to, id))
  const tried = results.length
  const started = results.filter(({ status }) => status === 'started').length
  if (records.length < RECOVERY_PAGE_SIZE || pagesLeft === 1) {
    return { tried, started }
  }
  const later = await recoverPages(db, to, pagesLeft - 1, records.at(-1))
  return { tried: tried + later.tried, started: started + later.started }
}

export const recoverOpenDispatches = async (to: ScheduleToFn) => {
  const db = await database()
  return await recoverPages(db, to, RECOVERY_PAGES)
}
