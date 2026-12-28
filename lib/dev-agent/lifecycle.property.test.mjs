import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { setImmediate as nextTick } from 'node:timers/promises'

import { eq } from 'drizzle-orm'
import * as fc from 'fast-check'

import { renewClaim, settle } from '../../agent/lib/claims.ts'
import { database } from '../../agent/lib/db.ts'
import { deliver } from '../../agent/lib/handoff.ts'
import { authorizedTurn } from '../../agent/lib/session.ts'
import { devAgentClaim, devAgentDispatch } from '../db/schema.ts'
import { INTERNAL } from '../spaces/identity.ts'
import { setLevel } from '../spaces/internal-agents.ts'
import { isStopped } from '../tasks/permissions.ts'
import { currentTask } from '../tasks/state.ts'
import { ADMIN, backdateAttempt } from '../testing/claims.mjs'
import {
  deliverAnswer,
  devLifecycle,
  isClaim,
  isRelease,
  isRenewal,
  isTaskRead,
  isTurnStart,
  loseConnection,
  sendToEve,
  settlesClaim,
  startProcess,
} from '../testing/dev-lifecycle.mjs'
import { createMember, reinstate, storeDecision, suspend, testWorkspace } from '../testing/workspace.mjs'
import { devActor } from './identity.ts'
import { handTask, recordMessage, withdrawTaskDispatches } from './records.ts'
import { STALE_DELIVERY_MS } from './timing.ts'

const SEED = 20_261_221
const RUNS = 200
const CHANNEL = 'design'
const LOST_AFTER_MINUTES = STALE_DELIVERY_MS / 60_000 + 1
const LEASE_MINUTES = 6
const MINUTE_MS = 60_000
const WAITS_FOR_A_CLAIM = 'another delivery is claiming the task'
const WAITS_FOR_THE_UNBLOCK = 'blocked'

const { db, team } = await testWorkspace({ sharedBoard: true, channels: [CHANNEL] })
const { devDecisionAnswered, takeFromDev } = await import('./app.ts')
const GIVERS = [
  { userId: await createMember(db, 'admin'), handle: 'admin' },
  { userId: await createMember(db, 'luca'), handle: 'luca' },
]
await setLevel(db, INTERNAL, 'dev', 'team')
const { clock, ringTimers, eve, reachService } = devLifecycle(await database())
const { principal } = await team.me()
const admin = team.as('admin')
const DEV = devActor(principal)
for (const level of ['error', 'warn']) {
  mock.method(console, level, () => {})
}

const REACHED = {
  'a dispatch was delivered': 0,
  'a delivery was refused because its person lost the right': 0,
  'a delivery failed for good': 0,
  'a claim that could not be saved left its dispatch at the released epoch': 0,
  'a claim answered after its lease left its dispatch at the released epoch': 0,
  'a claim answered after its lease gave way to another dispatch': 0,
  'a lapsed task was claimed before Board freed it': 0,
  'a reply waited for the claim of another delivery': 0,
  'a reply joined the turn that holds the task': 0,
  'a second reply followed the task that the first one resumed': 0,
  'a failed send left its dispatch at the released epoch': 0,
  'a stale delivery was taken over': 0,
  'a superseded attempt went on': 0,
  'a dispatch was withdrawn during its delivery': 0,
  'a task was taken back while Dev worked on it': 0,
  'a failed dispatch was retried': 0,
  'a dispatch changed person': 0,
  'a turn settled its claim': 0,
  'a cancelled turn gave the task back': 0,
  'a lapsed claim was taken again to settle': 0,
  'a lost claim was given up': 0,
  'a claim was renewed': 0,
  'a reply found the task waiting for a decision': 0,
  'the answer to a decision restarted the task': 0,
  'a request for changes opened a conversation': 0,
  'a dispatch stored before a withdrawal waited for it': 0,
}

const reach = (model, state) => {
  model.reached.add(state)
}

const stored = async (taskId) => {
  const [{ message }, dispatches, claims] = await Promise.all([
    team.thread(taskId, { limit: 1 }),
    db.select().from(devAgentDispatch).where(eq(devAgentDispatch.threadId, taskId)).orderBy(devAgentDispatch.createdAt),
    db.select().from(devAgentClaim).where(eq(devAgentClaim.taskId, taskId)),
  ])
  const { task } = currentTask(message)
  const lapsed = task.state !== message.task.state
  return { task, lapsed, dispatches, claims, claim: claims.at(0) ?? null }
}

const byId = (rows, id) => rows.find((row) => row.id === id)
const isHeldByDev = ({ task }) => task.state === 'claimed' && task.for === DEV

const releasedHow = (worker) => {
  if (worker.lateClaim) {
    return 'a claim answered after its lease left its dispatch at the released epoch'
  }
  return worker.lostClaimWrite
    ? 'a claim that could not be saved left its dispatch at the released epoch'
    : 'a failed send left its dispatch at the released epoch'
}

const reachDecision = (model, is, worker) => {
  if (is.status !== 'delivered') {
    return
  }
  if (model.answers.get(is.id) === 'accept' && worker.claimedForDev) {
    reach(model, 'the answer to a decision restarted the task')
  }
  if (worker.sawStopped) {
    assert.equal(worker.claimedForDev, undefined, 'a message took a task that waits for a decision')
    const asksForChanges = model.answers.get(is.id) === 'revise'
    reach(model, asksForChanges ? 'a request for changes opened a conversation' : 'a reply found the task waiting for a decision')
  }
}

const checkReply = (model, was, is, worker) => {
  assert.ok(is.status !== 'refused' || model.away !== null || worker.sawAway, `a reply of whoever may give work was refused: ${is.note}`)
  if (is.note === WAITS_FOR_A_CLAIM) {
    assert.equal(worker.result.status, 'unavailable', 'nobody is asked to deliver again a reply that waits')
    reach(model, 'a reply waited for the claim of another delivery')
  }
  if (was.taskEpoch !== null && is.status === 'delivered' && worker.sawEpoch > was.taskEpoch) {
    reach(model, 'a second reply followed the task that the first one resumed')
  }
  reachDecision(model, is, worker)
}

const checkFinish = (model, was, is, worker) => {
  assert.ok(is.status !== 'pending' || is.attempts < 3 || is.attempts < was.attempts, 'a third failure left its dispatch open')
  model.latest.delete(is.id)
  const mayTryAgain = is.status === 'pending' || is.status === 'failed'
  const released = worker.releasedEpoch === worker.claimsFrom + 1 && worker.claimedForDev && mayTryAgain
  const resumedAt = model.answers.get(is.id) === 'accept' ? worker.sawEpoch : worker.sawBlockedAt
  const bound = was.taskEpoch === null && is.taskEpoch === resumedAt ? resumedAt : was.taskEpoch
  assert.equal(is.taskEpoch, released ? worker.releasedEpoch : bound, 'a dispatch is not at the epoch that Board released')
  if (released) {
    reach(model, releasedHow(worker))
  }
  if (is.kind === 'message') {
    checkReply(model, was, is, worker)
  }
  if (worker.lateClaim && is.status === 'refused') {
    reach(model, 'a claim answered after its lease gave way to another dispatch')
  }
  if (is.status === 'delivered') {
    reach(model, 'a dispatch was delivered')
  }
  if (is.status === 'failed') {
    reach(model, 'a delivery failed for good')
  }
}

const checkDispatch = (model, was, is, worker) => {
  if (was?.status === 'delivering' && is.status === 'pending' && [WAITS_FOR_A_CLAIM, WAITS_FOR_THE_UNBLOCK].includes(is.note)) {
    model.attempts.set(is.id, was.attempts - 1)
    if (is.note === WAITS_FOR_THE_UNBLOCK) {
      reach(model, 'a dispatch stored before a withdrawal waited for it')
    }
  }
  assert.equal(is.attempts, model.attempts.get(is.id), 'the attempts are not the deliveries begun')
  if (model.withdrawn.has(is.id)) {
    assert.equal(is.status, 'refused', 'a withdrawn dispatch came back')
  }
  if (was && worker && ['status', 'key', 'taskEpoch', 'note'].some((column) => was[column] !== is[column])) {
    assert.equal(model.latest.get(is.id), worker, 'a superseded attempt changed its dispatch')
    if (is.status !== 'delivering') {
      checkFinish(model, was, is, worker)
    }
  }
}

const maySaveClaim = (model, was, is, worker) => {
  if (worker?.kind === 'delivery') {
    return model.latest.get(worker.dispatch) === worker && byId(was.dispatches, worker.dispatch).status === 'delivering'
  }
  return worker?.kind === 'settlement' && was.claim?.epoch === worker.turn.claimEpoch && is.claim.epoch === was.claim.epoch + 1
}

const mayDropClaim = (model, was, worker) =>
  model.claimSavedBy === worker || (worker.kind === 'settlement' && was.claim.epoch === worker.turn.claimEpoch)

const checkClaim = (model, was, is, worker) => {
  assert.ok(is.claims.length <= 1, 'a task has two claims')
  if (is.claim) {
    assert.ok(!was.claim || is.claim.epoch >= was.claim.epoch, 'the epoch of a stored claim went back')
    assert.ok(is.claim.epoch <= is.task.epoch, 'a claim that Board never gave is stored')
    if (is.claim.token !== was.claim?.token) {
      assert.ok(maySaveClaim(model, was, is, worker), 'a claim was saved without the latest attempt or the lapsed claim')
      assert.ok(is.claim.until.getTime() > Date.now(), 'a claim was saved after its lease')
      assert.ok(is.claim.epoch > model.savedUpTo, 'a claim older than one already released was saved')
      model.savedUpTo = is.claim.epoch
      model.claimSavedBy = worker
    }
  } else if (was.claim && worker) {
    assert.ok(mayDropClaim(model, was, worker), 'a claim was removed by a worker that did not hold it')
  }
}

const settledHow = ({ reclaimed, settlement }) => {
  if (settlement.action === 'release') {
    return 'a cancelled turn gave the task back'
  }
  return reclaimed ? 'a lapsed claim was taken again to settle' : 'a turn settled its claim'
}

const checkSettlement = (model, is, worker) => {
  if (worker.exchange && isClaim(worker.exchange) && !worker.exchange.response) {
    assert.equal(is.claim?.epoch, worker.turn.claimEpoch, 'a turn takes again a claim that is no longer its own')
  }
  if (worker.result === true) {
    assert.ok(worker.accepted, 'a turn reported a settlement that Board did not accept')
    reach(model, settledHow(worker))
  }
  if (worker.result === false && worker.triedToSettle) {
    reach(model, 'a lost claim was given up')
  }
}

const checkWorker = (model, is, worker) => {
  if (worker.exchange && isTurnStart(worker.exchange) && !worker.exchange.response) {
    assert.equal(model.latest.get(worker.dispatch), worker, 'a superseded or withdrawn attempt starts a turn')
  }
  if (worker.kind === 'settlement') {
    checkSettlement(model, is, worker)
    return
  }
  if (!worker.done) {
    return
  }
  assert.ok(!worker.error || worker.disturbed, `a ${worker.kind} failed on its own: ${worker.error?.stack}`)
  if (worker.kind === 'delivery' && model.latest.get(worker.dispatch) === worker) {
    assert.notEqual(byId(is.dispatches, worker.dispatch).status, 'delivering', 'a finished delivery left its dispatch open')
  }
}

const checkRules = (model, was, is, worker) => {
  for (const dispatch of is.dispatches) {
    checkDispatch(model, byId(was.dispatches, dispatch.id), dispatch, worker)
  }
  checkClaim(model, was, is, worker)
  if (worker) {
    assert.ok(!isStopped(was) || isStopped(is), 'Dev resumed a task that waits for a decision')
    checkWorker(model, is, worker)
  }
}

const pickFrom = (items, pick) => items[pick % items.length]
const running = (model) => model.workers.filter(({ done }) => !done)
const openDispatches = ({ stored: { dispatches }, latest }) =>
  dispatches.filter(({ id, status }) => status === 'pending' || (status === 'delivering' && !latest.has(id)))

const command = (name, { when, act }) => {
  let shown = name
  return {
    check: when,
    run: async (model, real) => {
      const was = model.stored
      const { detail, worker } = (await act(model, real)) ?? {}
      if (worker && !model.workers.includes(worker)) {
        model.workers.push(worker)
      }
      shown = detail === undefined ? name : `${name}(${detail})`
      const is = await stored(model.taskId)
      model.stored = is
      model.turns = eve.turnsOf(model.taskId)
      checkRules(model, was, is, worker)
    },
    toString: () => shown,
    [fc.cloneMethod]: () => command(name, { when, act }),
  }
}

const startWorker = async (model, details, work) =>
  await startProcess({ name: `${details.kind} ${model.workers.length}`, ...details }, work)
const deliverTo = async (model, dispatch) =>
  await startWorker(model, { kind: 'delivery', dispatch }, async () => await deliver(sendToEve, dispatch))

const startDelivery = (pick) =>
  command('deliver', {
    when: (model) => openDispatches(model).length > 0 && running(model).length < 4,
    act: async (model) => {
      const { id, status } = pickFrom(openDispatches(model), pick)
      if (status === 'delivering') {
        reach(model, 'a stale delivery was taken over')
      }
      model.attempts.set(id, model.attempts.get(id) + 1)
      const worker = await deliverTo(model, id)
      model.latest.set(id, worker)
      return { worker, detail: worker.name }
    },
  })

const deliverAgain = (pick) =>
  command('deliver what is already being delivered', {
    when: ({ latest }) => latest.size > 0,
    act: async (model) => {
      const [id] = pickFrom([...model.latest], pick)
      const { done } = await deliverTo(model, id)
      assert.ok(done, 'a delivery in progress began again')
    },
  })

const refuseDelivery = (pick) =>
  command('deliver for a suspended person', {
    when: (model) => openDispatches(model).length > 0,
    act: async (model) => {
      const { id, kind, userId, taskEpoch } = pickFrom(openDispatches(model), pick)
      model.attempts.set(id, model.attempts.get(id) + 1)
      await suspend(db, userId)
      await deliverTo(model, id)
      await reinstate(db, userId)
      const { task, dispatches } = await stored(model.taskId)
      assert.equal(byId(dispatches, id).status, 'refused')
      reach(model, 'a delivery was refused because its person lost the right')
      if (kind === 'task' && model.away === null && task.state === 'ready' && task.epoch === taskEpoch) {
        await authorize(
          model,
          GIVERS.find((giver) => giver.userId !== userId)
        )
      }
    },
  })

const loseDelivery = (pick) =>
  command('let a delivery go stale', {
    when: ({ latest }) => latest.size > 0,
    act: async (model) => {
      const [id, worker] = pickFrom([...model.latest], pick)
      await backdateAttempt(db, id, LOST_AFTER_MINUTES)
      model.latest.delete(id)
      return { detail: worker.name }
    },
  })

const recordSettlement = (model, worker, accepted) => {
  worker.triedToSettle = true
  if (accepted) {
    assert.ok(worker.turn.claimEpoch > model.withdrawnUpTo, 'Board accepted a settlement of a withdrawn claim')
    worker.accepted = true
  }
}

const recordAnswer = (model, worker) => {
  const { exchange } = worker
  const { ok } = exchange.response
  if (!ok) {
    worker.disturbed = true
  }
  if (isTaskRead(exchange)) {
    worker.sawAway = model.away !== null
    worker.sawTaskHeld = isHeldByDev(model.stored)
    worker.sawEpoch = model.stored.task.epoch
    worker.sawStopped = isStopped(model.stored)
    if (model.stored.task.state === 'blocked' && !worker.sawStopped) {
      worker.sawBlockedAt = model.stored.task.epoch
    }
  }
  if (settlesClaim(worker, exchange)) {
    recordSettlement(model, worker, ok)
  }
  if (isClaim(exchange)) {
    worker.claimedForDev = model.stored.task.for === DEV
    if (ok && worker.kind === 'delivery' && model.stored.lapsed) {
      reach(model, 'a lapsed task was claimed before Board freed it')
    }
  }
  if (isRelease(exchange)) {
    worker.releasesEpoch = model.stored.task.epoch
  }
  if (isRenewal(exchange) && ok) {
    reach(model, 'a claim was renewed')
  }
}

const checkTurnStart = async (model, { exchange, joins }) => {
  const { auth } = await exchange.request.clone().json()
  assert.equal(auth.attributes.claimEpoch, String(joins), 'a reply takes the claim away from the running turn')
  reach(model, 'a reply joined the turn that holds the task')
}

const reachAnswer = async (model, worker) => {
  if (!worker.exchange.response) {
    if (isTurnStart(worker.exchange) && worker.joins) {
      await checkTurnStart(model, worker)
    }
    await reachService(worker.exchange)
    recordAnswer(model, worker)
  }
}

const receiveAnswer = async (model, worker) => {
  await reachAnswer(model, worker)
  const { exchange } = worker
  if (isTaskRead(exchange)) {
    worker.joins = worker.sawTaskHeld && model.stored.claim?.epoch === worker.sawEpoch ? worker.sawEpoch : null
    worker.claimsFrom = worker.sawBlockedAt === undefined ? worker.sawEpoch : model.stored.task.epoch
  }
  if (exchange.response.ok && isRelease(exchange)) {
    worker.releasedEpoch = worker.releasesEpoch
  }
  if (exchange.response.ok && isClaim(exchange)) {
    const { claim } = await exchange.response.clone().json()
    if (Date.parse(claim.until) <= Date.now()) {
      worker.releasedEpoch = claim.epoch
      worker.lateClaim = true
    }
  }
  if (worker.kind === 'settlement' && isClaim(exchange)) {
    worker.reclaimed = true
  }
  await deliverAnswer(worker)
}

const HOW = {
  answered: async (model, _real, worker) => {
    await receiveAnswer(model, worker)
  },
  'reached, answer on its way': async (model, _real, worker) => {
    await reachAnswer(model, worker)
  },
  'reached, claim not saved': async (model, _real, worker) => {
    worker.failsClaimWrites = isClaim(worker.exchange)
    if (worker.failsClaimWrites) {
      worker.lostClaimWrite = true
    }
    await receiveAnswer(model, worker)
    worker.failsClaimWrites = false
  },
  lost: async (_model, _real, worker) => {
    worker.disturbed = true
    await loseConnection(worker)
  },
  'given up, still on its way': async (model, real, worker) => {
    const { exchange } = worker
    if (!exchange.response && exchange.name.startsWith('POST')) {
      real.late.push(exchange)
      model.late += 1
    }
    worker.disturbed = true
    await loseConnection(worker)
  },
}

const step = (how, pick) =>
  command('step', {
    when: (model) => running(model).length > 0,
    act: async (model, real) => {
      const worker = pickFrom(running(model), pick)
      const { name } = worker.exchange
      if (worker.kind === 'delivery' && model.latest.get(worker.dispatch) !== worker) {
        reach(model, 'a superseded attempt went on')
      }
      await HOW[how](model, real, worker)
      return { worker, detail: `${worker.name}: ${name} ${how}` }
    },
  })

const landLate = () =>
  command('late request arrives', {
    when: ({ late }) => late > 0,
    act: async (model, real) => {
      const exchange = real.late.shift()
      model.late -= 1
      await reachService(exchange)
      return { detail: exchange.name }
    },
  })

const lapse = () =>
  command('let the lease lapse', {
    when: ({ stored: { task } }) => task.state === 'claimed',
    act: () => {
      clock.ahead += LEASE_MINUTES * MINUTE_MS
    },
  })

const untilBoardFrees = async (taskId) => {
  ringTimers()
  await nextTick()
  const { message } = await team.thread(taskId, { limit: 1 })
  if (message.task.state === 'claimed') {
    await untilBoardFrees(taskId)
  }
}

const freeLapsed = () =>
  command('Board frees the lapsed task', {
    when: ({ stored: { lapsed } }) => lapsed,
    act: async (model) => {
      await untilBoardFrees(model.taskId)
    },
  })

const almostLapse = () =>
  command('let the lease come due', {
    when: ({ stored: { task } }) => task.state === 'claimed' && Date.parse(task.claim.until) - Date.now() > 4 * MINUTE_MS,
    act: () => {
      clock.ahead += 4 * MINUTE_MS
    },
  })

const turnWorker = async (model, details, pick, work) => {
  const turn = authorizedTurn(pickFrom(model.turns, pick))
  return await startWorker(model, { ...details, turn }, async () => await work(turn))
}

const startSettlement = (settlement, pick) =>
  command(settlement.action, {
    when: ({ turns }) => turns.length > 0,
    act: async (model) => {
      const worker = await turnWorker(model, { kind: 'settlement', settlement }, pick, async (turn) => await settle(turn, settlement))
      return { worker, detail: worker.name }
    },
  })

const startRenewal = (pick) =>
  command('renew', {
    when: ({ turns }) => turns.length > 0,
    act: async (model) => {
      const worker = await turnWorker(model, { kind: 'renewal' }, pick, renewClaim)
      return { worker, detail: worker.name }
    },
  })

const hand = async (model, userId, taskEpoch) => {
  const { dispatches: before } = await stored(model.taskId)
  const handed = await handTask(db, { userId, taskId: model.taskId, channel: CHANNEL, taskEpoch })
  if (!handed) {
    return
  }
  assert.equal(handed.userId, userId, 'a dispatch is not signed by whoever handed the task')
  const known = byId(before, handed.id)
  if (known) {
    assert.ok(['failed', 'refused', 'pending'].includes(known.status), 'a retry reset a dispatch that had not failed')
    assert.ok(!model.withdrawn.has(known.id), 'a retry reset a withdrawn dispatch')
    if (known.status !== 'pending') {
      reach(model, 'a failed dispatch was retried')
    }
    if (known.userId !== userId) {
      reach(model, 'a dispatch changed person')
    }
  }
  model.attempts.set(handed.id, 0)
}

const authorize = async (model, { userId }) => {
  const { message } = await team.thread(model.taskId, { limit: 1 })
  await hand(model, userId, message.task.epoch)
  const { dispatches } = await stored(model.taskId)
  const toCome = dispatches.find(
    ({ kind, status, taskEpoch }) => kind === 'task' && taskEpoch === message.task.epoch && ['pending', 'delivering'].includes(status)
  )
  assert.ok(toCome, 'a task handed to Dev has no delivery to come')
  assert.ok(toCome.status === 'delivering' || toCome.userId === userId, 'a delivery to come is not signed by whoever handed the task')
}

const handToDev = (pick) =>
  command('hand the task to Dev', {
    when: ({ away, stored: { task } }) =>
      (away === 'reassigned' && task.for !== DEV) || (away === null && ['failed', 'ready'].includes(task.state)),
    act: async (model) => {
      if (model.stored.task.state === 'failed') {
        await team.tasks.reopen(model.taskId)
      }
      if (model.away) {
        await team.tasks.assign(model.taskId, DEV)
      }
      model.away = null
      model.withdrawal = false
      await authorize(model, pickFrom(GIVERS, pick))
    },
  })

const askInThread = (pick) =>
  command('write to Dev in the thread', {
    when: ({ away, stored: { dispatches } }) => away === null && dispatches.length < 4,
    act: async (model) => {
      const { userId, handle } = pickFrom(GIVERS, pick)
      const { id } = await team.as(handle).reply(model.taskId, { text: '@dev continua', noSync: true })
      const dispatch = await recordMessage(db, { userId, messageId: id, threadId: model.taskId, channel: CHANNEL })
      model.attempts.set(dispatch.id, 0)
    },
  })

const lastGiverOf = ({ stored: { dispatches } }) => dispatches.findLast(({ taskEpoch }) => taskEpoch !== null).userId

const waitsForDecision = ({ away, stored: task }) => away === null && isStopped(task)

const answerDecision = (choice) =>
  command(`the referente answers ${choice}`, {
    when: (model) => waitsForDecision(model) && model.answers.size < 4,
    act: async (model) => {
      const { message: root } = await team.thread(model.taskId, { limit: 1 })
      const { id: replyId } = await admin.reply(model.taskId, { text: 'Decisione · Procediamo?', noSync: true })
      const { size } = model.answers
      const status = choice === 'revise' ? 'revision' : 'resumed'
      await storeDecision(db, { taskId: model.taskId, deciderId: ADMIN, version: size + 1, status, choice, replyId })
      if (choice !== 'revise') {
        await team.tasks.unblock(model.taskId)
      }
      await devDecisionAnswered(root, replyId)
      const { dispatches } = await stored(model.taskId)
      const { id, userId } = dispatches.find(({ messageId }) => messageId === replyId)
      assert.equal(userId, lastGiverOf(model), 'the answer to a decision is not signed by the last person who gave the task')
      model.attempts.set(id, 0)
      model.answers.set(id, choice)
    },
  })

const storeOwnWithdrawal = () =>
  command('Dev stores the dispatch of its withdrawal', {
    when: waitsForDecision,
    act: async (model) => {
      const { epoch: taskEpoch } = model.stored.task
      await hand(model, lastGiverOf(model), taskEpoch)
    },
  })

const withdrawRequest = () =>
  command('the request is withdrawn', {
    when: waitsForDecision,
    act: async (model) => {
      await team.tasks.unblock(model.taskId)
    },
  })

const takeAway = () =>
  command('assign the task to another person', {
    when: ({ away, stored: { task } }) => away === null && ['ready', 'blocked'].includes(task.state),
    act: async (model) => {
      await team.tasks.assign(model.taskId, null)
      model.away = 'reassigned'
      model.withdrawal = true
    },
  })

const cancel = () =>
  command('cancel the task', {
    when: ({ away, stored: { task } }) => away === null && ['ready', 'claimed', 'blocked'].includes(task.state),
    act: async (model) => {
      await admin.tasks.cancel(model.taskId, 'Annullato')
      model.away = 'canceled'
      model.withdrawal = true
    },
  })

const recordWithdrawal = async (model) => {
  for (const { id, status, taskEpoch } of model.stored.dispatches) {
    if (taskEpoch !== null && status !== 'delivered') {
      model.withdrawn.add(id)
      model.latest.delete(id)
      if (status === 'delivering') {
        reach(model, 'a dispatch was withdrawn during its delivery')
      }
    }
  }
  const { claim, task } = await stored(model.taskId)
  assert.equal(claim, null, 'a withdrawn task kept its claim')
  model.withdrawnUpTo = task.epoch
  model.withdrawal = false
}

const withdrawDispatches = () =>
  command('withdraw the dispatches', {
    when: ({ withdrawal }) => withdrawal,
    act: async (model) => {
      await withdrawTaskDispatches(db, model.taskId, 'Ritirato')
      await recordWithdrawal(model)
    },
  })

const takeBack = () =>
  command('take the task back', {
    when: ({ away, stored: { task } }) => away === null && task.for === DEV,
    act: async (model) => {
      const { task, claim } = model.stored
      const { message } = await team.thread(model.taskId, { limit: 1 })
      await takeFromDev(message)
      await recordWithdrawal(model)
      model.away = 'reassigned'
      if (task.state === 'claimed' && claim?.epoch === task.epoch) {
        reach(model, 'a task was taken back while Dev worked on it')
        const { task: free } = await stored(model.taskId)
        assert.deepEqual([free.state, free.for], ['ready', null], 'a task taken back from Dev is not free')
      }
    },
  })

const pick = fc.nat({ max: 5 })
const only = (make) => fc.constant(null).map(make)
const SETTLEMENTS = [
  { action: 'complete', text: 'Fatto' },
  { action: 'block', kind: 'needs_input', text: 'Procedo?' },
  { action: 'fail', text: 'Non riesco' },
  { action: 'block', kind: 'awaiting_approval', text: 'In attesa del referente.' },
  { action: 'release' },
]
const commands = fc.commands(
  [
    fc.oneof(
      { weight: 22, arbitrary: pick.map((worker) => step('answered', worker)) },
      { weight: 14, arbitrary: fc.tuple(fc.constantFrom(...Object.keys(HOW)), pick).map(([how, worker]) => step(how, worker)) },
      { weight: 6, arbitrary: pick.map(startDelivery) },
      { weight: 1, arbitrary: pick.map(deliverAgain) },
      { weight: 1, arbitrary: pick.map(refuseDelivery) },
      { weight: 2, arbitrary: pick.map(loseDelivery) },
      { weight: 4, arbitrary: only(landLate) },
      { weight: 1, arbitrary: only(lapse) },
      { weight: 3, arbitrary: only(freeLapsed) },
      { weight: 1, arbitrary: only(almostLapse) },
      { weight: 2, arbitrary: fc.tuple(fc.constantFrom(...SETTLEMENTS), pick).map(([how, turn]) => startSettlement(how, turn)) },
      { weight: 2, arbitrary: pick.map(startRenewal) },
      { weight: 3, arbitrary: pick.map(handToDev) },
      { weight: 1, arbitrary: pick.map(askInThread) },
      { weight: 2, arbitrary: fc.constantFrom('accept', 'revise').map(answerDecision) },
      { weight: 1, arbitrary: only(storeOwnWithdrawal) },
      { weight: 1, arbitrary: only(withdrawRequest) },
      { weight: 2, arbitrary: only(takeAway) },
      { weight: 1, arbitrary: only(takeBack) },
      { weight: 1, arbitrary: only(cancel) },
      { weight: 3, arbitrary: only(withdrawDispatches) }
    ),
  ],
  { maxCommands: 300, size: 'max' }
)

const runAll = async (model, real, sequence) => {
  const [next, ...rest] = sequence
  if (next) {
    assert.ok(next.check(model))
    await next.run(model, real)
    await runAll(model, real, rest)
  }
}

const goOn = step('answered', 0)
const answerOnItsWay = step('reached, answer on its way', 0)
const TURN = [startDelivery(0), goOn, goOn, goOn]
const LATE_SETTLEMENT = [...TURN, lapse(), startSettlement(SETTLEMENTS[0], 0), goOn]
const CLAIMED_AGAIN = [freeLapsed(), handToDev(0), startDelivery(0), step('answered', 1), step('answered', 1)]
const TAKEN_AWAY_AND_BACK = [takeAway(), withdrawDispatches(), handToDev(1)]
const BLOCKED = [...TURN, startSettlement(SETTLEMENTS[1], 0), goOn]
const STOPPED = [...TURN, startSettlement(SETTLEMENTS[3], 0), goOn]
const TWO_REPLIES = [
  askInThread(0),
  askInThread(1),
  startDelivery(0),
  startDelivery(0),
  answerOnItsWay,
  step('reached, answer on its way', 1),
]
const STARTS = {
  'the task is new': [],
  'a delivery is about to claim': [startDelivery(0), goOn],
  'a claim cannot be saved': [startDelivery(0), goOn, step('reached, claim not saved', 0)],
  'a claim is answered after its lease': [startDelivery(0), goOn, answerOnItsWay, lapse()],
  'two replies find the task blocked': [...BLOCKED, ...TWO_REPLIES],
  'a reply finds the task waiting for a decision': [...STOPPED, askInThread(0), startDelivery(0)],
  'the referente confirms': [...STOPPED, answerDecision('accept'), startDelivery(0)],
  'the referente asks for changes': [...STOPPED, answerDecision('revise'), startDelivery(0)],
  'Dev withdraws its request': [...STOPPED, storeOwnWithdrawal(), startDelivery(0), goOn, withdrawRequest()],
  'the second reply is delivered again': [
    ...BLOCKED,
    ...TWO_REPLIES,
    goOn,
    step('answered', 1),
    goOn,
    step('answered', 1),
    goOn,
    startDelivery(0),
  ],
  'another delivery claims before a claim is saved': [startDelivery(0), goOn, answerOnItsWay, lapse(), ...CLAIMED_AGAIN],
  'a turn holds the task': TURN,
  'the lease of a turn comes due': [...TURN, almostLapse()],
  'the task comes back before a late turn reads it': [...LATE_SETTLEMENT, ...TAKEN_AWAY_AND_BACK],
  'the task comes back before a late turn claims it': [...LATE_SETTLEMENT, goOn, ...TAKEN_AWAY_AND_BACK],
  'another delivery claims before a late turn reads the task': [...LATE_SETTLEMENT, ...CLAIMED_AGAIN],
  'another delivery claims before a late turn saves its claim': [...LATE_SETTLEMENT, goOn, answerOnItsWay, lapse(), ...CLAIMED_AGAIN],
}

const newTask = async () => {
  clock.ahead = 0
  const { task: root } = await admin.tasks.create(CHANNEL, { text: 'Correggi le date', for: DEV, noSync: true })
  const model = {
    taskId: root.id,
    attempts: new Map(),
    latest: new Map(),
    withdrawn: new Set(),
    answers: new Map(),
    reached: new Set(),
    workers: [],
    turns: [],
    late: 0,
    away: null,
    withdrawal: false,
    withdrawnUpTo: -1,
    savedUpTo: 0,
    claimSavedBy: null,
  }
  const real = { late: [] }
  model.stored = await stored(root.id)
  await authorize(model, GIVERS[0])
  model.stored = await stored(root.id)
  return { model, real }
}

const stopWorkers = async (workers) => {
  const [worker] = running({ workers })
  if (worker) {
    await loseConnection(worker)
    await stopWorkers(workers)
  }
}

test('random interleavings of deliveries, turns and withdrawals keep the rules of the @dev lifecycle', async () => {
  await fc.assert(
    fc.asyncProperty(fc.constantFrom(...Object.keys(STARTS)), commands, async (start, sequence) => {
      const state = await newTask()
      try {
        await runAll(state.model, state.real, STARTS[start])
        await fc.asyncModelRun(() => state, sequence)
      } finally {
        await stopWorkers(state.model.workers)
      }
      for (const name of state.model.reached) {
        REACHED[name] += 1
      }
    }),
    { numRuns: RUNS, seed: SEED }
  )
  const missed = Object.keys(REACHED).filter((name) => REACHED[name] === 0)
  assert.deepEqual(missed, [], 'the sequences never reached these states')
})
