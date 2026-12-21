import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { setImmediate as nextTick } from 'node:timers/promises'

import { eq } from 'drizzle-orm'
import * as fc from 'fast-check'

import { adminFacts } from '../../agent/lib/admin.ts'
import { renewClaim, settle } from '../../agent/lib/claims.ts'
import { database } from '../../agent/lib/db.ts'
import { deliver } from '../../agent/lib/handoff.ts'
import { adminAuth, authorizedTurn } from '../../agent/lib/session.ts'
import { devAgentClaim, devAgentDispatch, devAgentPublication } from '../db/schema.ts'
import { currentTask } from '../tasks/state.ts'
import { ADMIN, backdateAttempt } from '../testing/claims.mjs'
import {
  deliverAnswer,
  devLifecycle,
  isBranch,
  isClaim,
  isPullRequest,
  isPullRequestSearch,
  isRelease,
  isRenewal,
  isSettlement,
  isTaskRead,
  isTurnStart,
  loseConnection,
  sendToEve,
  startProcess,
} from '../testing/dev-lifecycle.mjs'
import { createMember, reinstate, suspend, testWorkspace } from '../testing/workspace.mjs'
import { devActor } from './identity.ts'
import { createPublication, invalidatePublications } from './publications.ts'
import { authorizeThread, createDispatch, retryTaskDispatch, withdrawTaskDispatches } from './records.ts'
import { STALE_DELIVERY_MS } from './timing.ts'

const SEED = 20_261_221
const RUNS = 200
const CHANNEL = 'design'
const LOST_AFTER_MINUTES = STALE_DELIVERY_MS / 60_000 + 1
const LEASE_MINUTES = 6
const MINUTE_MS = 60_000
const WAITS_FOR_A_CLAIM = 'another delivery is claiming the task'

const { db, team } = await testWorkspace({ sharedBoard: true, channels: [CHANNEL] })
await createMember(db, 'admin')
const { default: publishTool } = await import('../../agent/tools/publish_pull_request.ts')
const { clock, ringTimers, github, eve, reachService } = devLifecycle(await database())
const { principal } = await team.me()
const admin = team.as('admin')
const DEV = devActor(principal)
for (const level of ['error', 'warn']) {
  mock.method(console, level, () => {})
}

const REACHED = {
  'a dispatch was delivered': 0,
  'a delivery was deferred': 0,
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
  'a failed dispatch was retried': 0,
  'a turn settled its claim': 0,
  'a lapsed claim was taken again to settle': 0,
  'a lost claim was given up': 0,
  'a claim was renewed': 0,
  'a publication was published': 0,
  'a publication was invalidated': 0,
  'a publication was withdrawn too late': 0,
  'two publishers worked on one publication': 0,
  'a publisher found the publication claimed by another': 0,
  'a publisher found the task withdrawn': 0,
  'a publication stopped without a pull request': 0,
  'a lost pull request was found again': 0,
  'a pull request was opened after its publisher gave up': 0,
}

const reach = (model, state) => {
  model.reached.add(state)
}

const stored = async (taskId) => {
  const [{ message }, dispatches, claims, publications] = await Promise.all([
    team.thread(taskId, { limit: 1 }),
    db.select().from(devAgentDispatch).where(eq(devAgentDispatch.threadId, taskId)).orderBy(devAgentDispatch.createdAt),
    db.select().from(devAgentClaim).where(eq(devAgentClaim.taskId, taskId)),
    db.select().from(devAgentPublication).where(eq(devAgentPublication.threadId, taskId)),
  ])
  const { task } = currentTask(message)
  const lapsed = task.state !== message.task.state
  return { task, lapsed, dispatches, claims, claim: claims.at(0) ?? null, publications }
}

const byId = (rows, id) => rows.find((row) => row.id === id)
const isHeldByDev = ({ task }) => task.state === 'claimed' && task.for === DEV
const MAY_BECOME = {
  pending: ['pending', 'publishing', 'invalidated'],
  publishing: ['publishing', 'published'],
  published: ['published'],
  invalidated: ['invalidated'],
}

const releasedHow = (worker) => {
  if (worker.lateClaim) {
    return 'a claim answered after its lease left its dispatch at the released epoch'
  }
  return worker.lostClaimWrite
    ? 'a claim that could not be saved left its dispatch at the released epoch'
    : 'a failed send left its dispatch at the released epoch'
}

const checkReply = (model, was, is, worker) => {
  assert.ok(model.away !== null || is.status !== 'refused', `a reply of the administrator was refused: ${is.note}`)
  if (is.note === WAITS_FOR_A_CLAIM) {
    assert.equal(worker.result.status, 'unavailable', 'nobody is asked to deliver again a reply that waits')
    reach(model, 'a reply waited for the claim of another delivery')
  }
  if (was.taskEpoch !== null && is.status === 'delivered' && worker.sawEpoch > was.taskEpoch) {
    reach(model, 'a second reply followed the task that the first one resumed')
  }
}

const checkFinish = (model, was, is, worker) => {
  assert.ok(is.status !== 'pending' || is.attempts < 3, 'a third failure left its dispatch open')
  model.latest.delete(is.id)
  const mayTryAgain = is.status === 'pending' || is.status === 'failed'
  const released = worker.releasedEpoch === worker.claimsFrom + 1 && worker.claimedForDev && mayTryAgain
  const bound = was.taskEpoch === null && is.taskEpoch === worker.sawBlockedAt ? worker.sawBlockedAt : was.taskEpoch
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
  if (was?.status === 'delivering' && is.status === 'pending' && is.note === WAITS_FOR_A_CLAIM) {
    model.attempts.set(is.id, was.attempts - 1)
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

const checkPublication = (model, was, is, worker) => {
  if (was && was.status !== is.status) {
    assert.ok(MAY_BECOME[was.status].includes(is.status), `a publication went from ${was.status} to ${is.status}`)
  }
  if (was?.status === 'pending' && is.status === 'publishing') {
    assert.equal(worker?.publication, is.id)
    assert.ok(worker.sawTaskHeld, 'a publisher claimed a publication of a withdrawn task')
    assert.ok(!model.publishers.has(is.id), 'two publishers claimed one publication')
    model.publishers.set(is.id, worker)
  }
  const pulls = github.pullsOf(is.id)
  assert.ok(pulls.length <= 1, 'a publication has two pull requests')
  if (pulls.length) {
    assert.ok(['publishing', 'published'].includes(is.status), `a pull request exists for a publication that is ${is.status}`)
  }
  assert.ok(is.status !== 'published' || pulls.length, 'a published publication has no pull request')
  assert.equal(is.pullUrl, is.status === 'published' ? pulls[0].html_url : null, 'a publication does not record its pull request')
  if (is.status === 'published') {
    reach(model, 'a publication was published')
  }
}

const checkSettlement = (model, is, worker) => {
  if (worker.exchange && isClaim(worker.exchange) && !worker.exchange.response) {
    assert.equal(is.claim?.epoch, worker.turn.claimEpoch, 'a turn takes again a claim that is no longer its own')
  }
  if (worker.result === true) {
    assert.ok(worker.accepted, 'a turn reported a settlement that Board did not accept')
    reach(model, worker.reclaimed ? 'a lapsed claim was taken again to settle' : 'a turn settled its claim')
  }
  if (worker.result === false && worker.triedToSettle) {
    reach(model, 'a lost claim was given up')
  }
}

const checkRefusal = (model, worker) => {
  if (model.publishers.get(worker.publication) === worker) {
    assert.ok(worker.disturbed, 'a publisher with its claim failed on its own')
  } else if (worker.readTask) {
    reach(model, worker.sawTaskHeld ? 'a publisher found the publication claimed by another' : 'a publisher found the task withdrawn')
  }
  if (worker.lookedUp && !worker.disturbed) {
    reach(model, 'a publication stopped without a pull request')
  }
}

const checkPublisher = (model, is, worker) => {
  const { result, publication } = worker
  if (result?.ok === true) {
    assert.equal(result.url, byId(is.publications, publication).pullUrl)
  }
  if (result?.ok === true && model.publishers.get(publication) !== worker) {
    reach(model, 'a lost pull request was found again')
  }
  if (result?.ok === false) {
    checkRefusal(model, worker)
  }
}

const checkWorker = (model, is, worker) => {
  if (worker.exchange && isBranch(worker.exchange)) {
    assert.equal(model.publishers.get(worker.publication), worker, 'a publisher writes to GitHub without its claim')
  }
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
  if (worker.kind === 'publisher') {
    checkPublisher(model, is, worker)
  }
}

const checkRules = (model, was, is, worker) => {
  for (const dispatch of is.dispatches) {
    checkDispatch(model, byId(was.dispatches, dispatch.id), dispatch, worker)
  }
  checkClaim(model, was, is, worker)
  for (const publication of is.publications) {
    checkPublication(model, byId(was.publications, publication.id), publication, worker)
  }
  if (worker) {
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
  await startWorker(model, { kind: 'delivery', dispatch }, async () => await deliver(sendToEve, () => {}, dispatch))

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

const deferDelivery = (pick) =>
  command('deliver without an administrator', {
    when: (model) => openDispatches(model).length > 0,
    act: async (model) => {
      const { id } = pickFrom(openDispatches(model), pick)
      await suspend(db, ADMIN)
      await deliverTo(model, id)
      await reinstate(db, ADMIN)
      const { dispatches } = await stored(model.taskId)
      assert.equal(byId(dispatches, id).status, 'pending')
      reach(model, 'a delivery was deferred')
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
    worker.readTask = true
    worker.sawTaskHeld = isHeldByDev(model.stored)
    worker.sawEpoch = model.stored.task.epoch
    if (model.stored.task.state === 'blocked') {
      worker.sawBlockedAt = model.stored.task.epoch
    }
  }
  if (isPullRequestSearch(exchange)) {
    worker.lookedUp = true
  }
  if (isSettlement(exchange)) {
    recordSettlement(model, worker, ok)
  }
  if (isClaim(exchange)) {
    worker.claimedForDev = model.stored.task.for === DEV
    if (ok && worker.kind === 'delivery' && model.stored.lapsed) {
      reach(model, 'a lapsed task was claimed before Board freed it')
    }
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
    worker.releasedEpoch = model.stored.task.epoch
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
  answered: async (model, real, worker) => {
    await receiveAnswer(model, worker)
  },
  'reached, answer on its way': async (model, real, worker) => {
    await reachAnswer(model, worker)
  },
  'reached, claim not saved': async (model, real, worker) => {
    worker.failsClaimWrites = isClaim(worker.exchange)
    if (worker.failsClaimWrites) {
      worker.lostClaimWrite = true
    }
    await receiveAnswer(model, worker)
    worker.failsClaimWrites = false
  },
  lost: async (model, real, worker) => {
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
      const { ok } = await reachService(exchange)
      if (ok && isPullRequest(exchange)) {
        reach(model, 'a pull request was opened after its publisher gave up')
      }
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

const turnWorker = async (model, kind, pick, work) => {
  const turn = authorizedTurn(pickFrom(model.turns, pick))
  return await startWorker(model, { kind, turn }, async () => await work(turn))
}

const startSettlement = (settlement, pick) =>
  command(settlement.action, {
    when: ({ turns }) => turns.length > 0,
    act: async (model) => {
      const worker = await turnWorker(model, 'settlement', pick, async (turn) => await settle(turn, settlement))
      return { worker, detail: worker.name }
    },
  })

const startRenewal = (pick) =>
  command('renew', {
    when: ({ turns }) => turns.length > 0,
    act: async (model) => {
      const worker = await turnWorker(model, 'renewal', pick, renewClaim)
      return { worker, detail: worker.name }
    },
  })

const authorize = async (model) => {
  const { message } = await team.thread(model.taskId, { limit: 1 })
  const thread = { adminUserId: ADMIN, threadId: model.taskId, channel: CHANNEL }
  await authorizeThread(db, thread)
  await retryTaskDispatch(db, model.taskId, message.task.epoch)
  const { dispatches } = await stored(model.taskId)
  for (const { id, attempts } of dispatches) {
    if (attempts === 0 && model.attempts.get(id) > 0) {
      assert.ok(['failed', 'refused'].includes(byId(model.stored.dispatches, id).status), 'a retry reset a dispatch that had not failed')
      assert.ok(!model.withdrawn.has(id), 'a retry reset a withdrawn dispatch')
      model.attempts.set(id, 0)
      reach(model, 'a failed dispatch was retried')
    }
  }
  const dispatch = await createDispatch(db, { ...thread, kind: 'task', messageId: model.taskId, taskEpoch: message.task.epoch })
  if (dispatch && !model.attempts.has(dispatch.id)) {
    model.attempts.set(dispatch.id, 0)
  }
  const { dispatches: authorized } = await stored(model.taskId)
  assert.ok(
    authorized.some(
      ({ kind, status, taskEpoch }) => kind === 'task' && taskEpoch === message.task.epoch && ['pending', 'delivering'].includes(status)
    ),
    'a task handed to Dev has no delivery to come'
  )
}

const handToDev = () =>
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
      model.withdrawal = null
      await authorize(model)
    },
  })

const askInThread = () =>
  command('write to Dev in the thread', {
    when: ({ away, stored: { dispatches } }) => away === null && dispatches.length < 4,
    act: async (model) => {
      const { id } = await admin.reply(model.taskId, { text: '@dev continua', noSync: true })
      const thread = { adminUserId: ADMIN, threadId: model.taskId, channel: CHANNEL }
      const dispatch = await createDispatch(db, { ...thread, kind: 'message', messageId: id })
      model.attempts.set(dispatch.id, 0)
    },
  })

const takeAway = () =>
  command('assign the task to another person', {
    when: ({ away, stored: { task } }) => away === null && ['ready', 'blocked'].includes(task.state),
    act: async (model) => {
      await team.tasks.assign(model.taskId, null)
      model.away = 'reassigned'
      model.withdrawal = 'dispatches'
    },
  })

const cancel = () =>
  command('cancel the task', {
    when: ({ away, stored: { task } }) => away === null && ['ready', 'claimed', 'blocked'].includes(task.state),
    act: async (model) => {
      await admin.tasks.cancel(model.taskId, 'Annullato')
      model.away = 'canceled'
      model.withdrawal = 'dispatches'
    },
  })

const withdrawDispatches = () =>
  command('withdraw the dispatches', {
    when: ({ withdrawal }) => withdrawal === 'dispatches',
    act: async (model) => {
      await withdrawTaskDispatches(db, model.taskId, 'Ritirato')
      for (const { id, status, taskEpoch } of model.stored.dispatches) {
        if (taskEpoch !== null && status !== 'delivered') {
          model.withdrawn.add(id)
          model.latest.delete(id)
          if (status === 'delivering') {
            reach(model, 'a dispatch was withdrawn during its delivery')
          }
        }
      }
      const { claim } = await stored(model.taskId)
      assert.equal(claim, null, 'a withdrawn task kept its claim')
      model.withdrawnUpTo = model.stored.task.epoch
      model.withdrawal = 'publications'
    },
  })

const withdrawPublications = () =>
  command('invalidate the publications', {
    when: ({ withdrawal }) => withdrawal === 'publications',
    act: async (model) => {
      await invalidatePublications(db, model.taskId)
      const { publications } = await stored(model.taskId)
      for (const { id, status } of publications) {
        assert.notEqual(status, 'pending', 'a withdrawn task kept a pending publication')
        if (status === 'invalidated') {
          reach(model, 'a publication was invalidated')
        }
        if (byId(model.stored.publications, id).status === 'publishing') {
          reach(model, 'a publication was withdrawn too late')
        }
      }
      model.withdrawal = null
    },
  })

const DELETED_FILE = {
  path: 'lib/old.ts',
  status: 'D',
  oldSha: 'd'.repeat(40),
  mode: null,
  sha: null,
  oldContent: new Uint8Array(),
  content: null,
}

const preparePublication = () =>
  command('prepare a publication', {
    when: ({ turns, prepared }) => turns.length > 0 && prepared.length < 3,
    act: async (model) => {
      const draft = { threadId: model.taskId, base: 'a'.repeat(40), title: 'T', body: 'B', files: [DELETED_FILE] }
      const { id } = await createPublication(db, draft)
      model.prepared.push(id)
    },
  })

const publish = (pick) =>
  command('publish', {
    when: (model) => model.prepared.length > 0 && running(model).length < 4,
    act: async (model) => {
      const id = pickFrom(model.prepared, pick)
      const auth = adminAuth(await adminFacts(), authorizedTurn(model.turns[0]))
      if (running(model).some((worker) => worker.publication === id)) {
        reach(model, 'two publishers worked on one publication')
      }
      const worker = await startWorker(
        model,
        { kind: 'publisher', publication: id },
        async () => await publishTool.execute({ publication: id }, { session: { auth: { current: auth } } })
      )
      return { worker, detail: worker.name }
    },
  })

const pick = fc.nat({ max: 5 })
const only = (make) => fc.constant(null).map(make)
const SETTLEMENTS = [
  { action: 'complete', text: 'Fatto' },
  { action: 'block', kind: 'awaiting_approval', text: 'Pubblico?' },
  { action: 'fail', text: 'Non riesco' },
]
const commands = fc.commands(
  [
    fc.oneof(
      { weight: 22, arbitrary: pick.map((worker) => step('answered', worker)) },
      { weight: 14, arbitrary: fc.tuple(fc.constantFrom(...Object.keys(HOW)), pick).map(([how, worker]) => step(how, worker)) },
      { weight: 6, arbitrary: pick.map(startDelivery) },
      { weight: 1, arbitrary: pick.map(deliverAgain) },
      { weight: 1, arbitrary: pick.map(deferDelivery) },
      { weight: 2, arbitrary: pick.map(loseDelivery) },
      { weight: 4, arbitrary: only(landLate) },
      { weight: 1, arbitrary: only(lapse) },
      { weight: 3, arbitrary: only(freeLapsed) },
      { weight: 1, arbitrary: only(almostLapse) },
      { weight: 2, arbitrary: fc.tuple(fc.constantFrom(...SETTLEMENTS), pick).map(([how, turn]) => startSettlement(how, turn)) },
      { weight: 2, arbitrary: pick.map(startRenewal) },
      { weight: 3, arbitrary: only(handToDev) },
      { weight: 1, arbitrary: only(askInThread) },
      { weight: 2, arbitrary: only(takeAway) },
      { weight: 1, arbitrary: only(cancel) },
      { weight: 3, arbitrary: only(withdrawDispatches) },
      { weight: 3, arbitrary: only(withdrawPublications) },
      { weight: 2, arbitrary: only(preparePublication) },
      { weight: 4, arbitrary: pick.map(publish) }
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
const TURN = [startDelivery(0), goOn, goOn, goOn, preparePublication()]
const LATE_SETTLEMENT = [...TURN, lapse(), startSettlement(SETTLEMENTS[0], 0), goOn]
const CLAIMED_AGAIN = [freeLapsed(), handToDev(), startDelivery(0), step('answered', 1), step('answered', 1)]
const TAKEN_AWAY_AND_BACK = [takeAway(), withdrawDispatches(), withdrawPublications(), handToDev()]
const BLOCKED = [...TURN, startSettlement(SETTLEMENTS[1], 0), goOn]
const TWO_REPLIES = [
  askInThread(),
  askInThread(),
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
  'a pull request is about to be opened': [...TURN, publish(0), goOn, goOn, goOn],
  'two publishers are at work': [...TURN, publish(0), publish(0)],
}

const newTask = async () => {
  clock.ahead = 0
  const { task: root } = await admin.tasks.create(CHANNEL, { text: 'Correggi le date', for: DEV, noSync: true })
  const model = {
    taskId: root.id,
    attempts: new Map(),
    latest: new Map(),
    withdrawn: new Set(),
    publishers: new Map(),
    reached: new Set(),
    workers: [],
    turns: [],
    prepared: [],
    late: 0,
    away: null,
    withdrawal: null,
    withdrawnUpTo: -1,
    savedUpTo: 0,
    claimSavedBy: null,
  }
  const real = { late: [] }
  model.stored = await stored(root.id)
  await authorize(model)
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

test('random interleavings of deliveries, turns, withdrawals and publishers keep the rules of the @dev lifecycle', async () => {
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
