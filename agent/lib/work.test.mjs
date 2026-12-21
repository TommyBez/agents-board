import assert from 'node:assert/strict'
import { before, test } from 'node:test'

import { registerInternalChannels } from '../../lib/channels/visibility.ts'
import { authorizeThread, beginDelivery, createDispatch, finishDelivery, pendingTaskDispatches } from '../../lib/dev-agent/records.ts'
import { ADMIN, storeClaim } from '../../lib/testing/claims.mjs'
import { testDatabase } from '../../lib/testing/database.mjs'
import { archiveChannel, createMember, joinChannel, makePrivate } from '../../lib/testing/workspace.mjs'
import { mayPublishFrom, prepareDispatch } from './work.ts'

const facts = { adminUserId: ADMIN, adminHandle: 'anna', appPrincipal: 'team' }
const admin = { principal: 'team', profile: 'anna' }
const task = { owner: 'team', state: 'ready', epoch: 2, by: 'team+anna', for: 'team+dev' }
const root = { id: 'm1', channel: 'design', by: admin, text: 'Write the docs', task }
const reply = { id: 'm2', channel: 'design', by: admin, text: 'Include examples' }
const request = {
  kind: 'message',
  threadId: 'm1',
  messageId: 'm2',
  channel: 'design',
  taskEpoch: null,
  adminUserId: ADMIN,
  createdAt: new Date(),
}
const board = (message, ...replies) => ({ thread: () => ({ message, replies }) })
const changedTo = (changes) => board({ ...root, task: { ...task, ...changes } })

const { db } = await testDatabase()
const dispatchStatus = async (team, record, admins = facts) => {
  const { status } = await prepareDispatch(db, team, record, admins)
  return status
}

before(async () => {
  await createMember(db, 'admin')
  await registerInternalChannels(db, ['design', 'private'])
  await authorizeThread(db, request)
})

test('expired or transferred authority stops a dispatch before any Board read', async () => {
  const expired = { ...request, createdAt: new Date(0) }
  assert.equal(await dispatchStatus({}, expired), 'expired')
  assert.equal(await dispatchStatus({}, request, { ...facts, adminUserId: 'other' }), 'refused')
})

test('only the authorized epoch of a ready task may be claimed', async () => {
  const assignment = { ...request, kind: 'task', messageId: 'm1', taskEpoch: 2 }
  const ready = await prepareDispatch(db, changedTo({}), assignment, facts)
  assert.equal(ready.status, 'ready')
  assert.equal(ready.task, 'claim')
  assert.equal(await dispatchStatus(changedTo({ state: 'waiting' }), assignment), 'deferred')
  const claimUntil = (until) => changedTo({ state: 'claimed', claim: { actor: task.for, until: new Date(until).toISOString() } })
  const lapsed = await prepareDispatch(db, claimUntil(Date.now() - 1), assignment, facts)
  assert.equal(lapsed.task, 'claim')
  assert.equal(await dispatchStatus(claimUntil(Date.now() + 60_000), assignment), 'refused')
  await Promise.all(
    [{ epoch: 3 }, { state: 'claimed' }, { state: 'blocked' }, { for: 'other+dev' }].map(async (change) => {
      assert.equal(await dispatchStatus(changedTo(change), assignment), 'refused', JSON.stringify(change))
    })
  )
})

test('a mention grants authority only for the actual admin message in its original thread', async () => {
  const opened = { ...root, id: 'm10' }
  const mention = { ...reply, text: '@dev include examples' }
  const record = { ...request, threadId: opened.id }
  const result = await prepareDispatch(db, board(opened, mention), record, facts)
  assert.equal(result.status, 'ready')
  assert.equal(result.trigger.text, mention.text)
  assert.equal(result.task, null)
  await Promise.all(
    [reply, { ...mention, deleted: true }, { ...mention, id: 'm3' }, { ...mention, by: { ...admin, profile: 'other' } }].map(
      async (other) => {
        assert.equal(await dispatchStatus(board(opened, other), record), 'refused', JSON.stringify(other))
      }
    )
  )
  assert.equal(await dispatchStatus(board({ ...opened, channel: 'other' }, mention), record), 'refused')
  assert.equal(await dispatchStatus(board({ ...opened, deleted: true }, mention), record), 'refused')
})

test('an authorized reply keeps its retry budget while an unblocked task waits on dependencies', async () => {
  const dispatch = await createDispatch(db, request)
  const attempt = await beginDelivery(db, dispatch.id)
  const rootIn = (state) => ({ ...root, task: { ...task, state } })
  const waiting = rootIn('waiting')
  const team = { ...board(rootIn('blocked'), reply), tasks: { unblock: () => waiting } }
  const decision = await prepareDispatch(db, team, attempt, facts)
  assert.equal(decision.status, 'deferred')
  await finishDelivery(db, attempt, decision)
  const [pending] = await pendingTaskDispatches(db, request.channel)
  assert.equal(pending.id, dispatch.id)
  assert.equal(pending.attempts, 0)
  assert.equal(pending.taskEpoch, task.epoch)

  const next = await beginDelivery(db, pending.id)
  const ready = await prepareDispatch(db, board(root, reply), next, facts)
  assert.equal(ready.task, 'claim')
  assert.equal(ready.trigger.text, reply.text)
  const reassigned = { ...root, task: { ...task, for: 'other+dev' } }
  assert.equal(await dispatchStatus(board(reassigned, reply), next), 'refused')
})

test('a second reply to a blocked task steers the turn that the first one resumed', async () => {
  const opened = { ...root, id: 'm20' }
  const again = { ...reply, id: 'm21' }
  const second = { ...request, threadId: opened.id, messageId: again.id }
  await authorizeThread(db, second)
  const dispatch = await createDispatch(db, second)
  const attempt = await beginDelivery(db, dispatch.id)
  const rootIn = (state, epoch) => ({ ...opened, task: { ...task, state, epoch } })
  const claimed = rootIn('claimed', task.epoch + 1)
  await storeClaim(db, { taskId: opened.id, epoch: task.epoch + 1, token: 'first', until: new Date(Date.now() + 300_000) })
  const readBlocked = { ...board(rootIn('blocked', task.epoch), again), tasks: { unblock: () => claimed } }
  const { status, task: held, epoch } = await prepareDispatch(db, readBlocked, attempt, facts)
  assert.deepEqual({ status, held, epoch }, { status: 'ready', held: 'held', epoch: task.epoch + 1 })

  const retried = await prepareDispatch(db, board(claimed, again), { ...attempt, taskEpoch: task.epoch }, facts)
  assert.equal(retried.task, 'held')
  const released = await prepareDispatch(db, board(rootIn('ready', task.epoch + 1), again), { ...attempt, taskEpoch: task.epoch }, facts)
  assert.equal(released.task, 'claim')
  const blockedAgain = await prepareDispatch(
    db,
    board(rootIn('blocked', task.epoch + 1), again),
    { ...attempt, taskEpoch: task.epoch },
    facts
  )
  assert.equal(blockedAgain.status, 'ready')
  assert.equal(blockedAgain.task, null)
})

test('a reply waits while the claim of another delivery is not stored yet, and takes the task once that claim has lapsed', async () => {
  const opened = { ...root, id: 'm30' }
  const again = { ...reply, id: 'm31' }
  const record = { ...request, threadId: opened.id, messageId: again.id }
  await authorizeThread(db, record)
  const claimedUntil = (until) => ({
    ...opened,
    task: { ...task, state: 'claimed', epoch: task.epoch + 1, claim: { actor: task.for, until: new Date(until).toISOString() } },
  })
  const claiming = board(claimedUntil(Date.now() + 60_000), again)
  const resuming = { ...record, taskEpoch: task.epoch }
  assert.equal(await dispatchStatus(claiming, record), 'deferred')
  assert.equal(await dispatchStatus(claiming, resuming), 'deferred')
  const lost = await prepareDispatch(db, board(claimedUntil(Date.now() - 1), again), resuming, facts)
  assert.equal(lost.task, 'claim')
})

test('an authorized reply steers only the matching held claim', async () => {
  const inspect = async (state, epoch) =>
    await prepareDispatch(db, board({ ...root, task: { ...task, state, epoch } }, reply), request, facts)
  await storeClaim(db, {
    taskId: root.id,
    epoch: 3,
    token: 'proof',
    until: new Date(Date.now() + 300_000),
  })
  const held = await inspect('claimed', 3)
  assert.equal(held.task, 'held')
  assert.equal(held.epoch, 3)
  const superseded = await inspect('claimed', 4)
  assert.equal(superseded.status, 'deferred')
})

test('private membership and archive state are checked before reading an authorized thread', async () => {
  const channel = 'private'
  const record = { ...request, channel, threadId: 'm3' }
  await authorizeThread(db, record)
  await makePrivate(db, channel, request.adminUserId)
  assert.equal(await dispatchStatus({}, record), 'refused')
  await joinChannel(db, channel, request.adminUserId)
  const team = board({ ...root, id: 'm3', channel }, { ...reply, channel })
  assert.equal(await dispatchStatus(team, record), 'ready')
  await archiveChannel(db, channel)
  assert.equal(await dispatchStatus({}, record), 'refused')
})

test('publication needs a live claim by Dev on the authorized task, even after a new approval', () => {
  const app = 'vercel:project:prj_1:production'
  const productionFacts = { adminUserId: 'u_admin', adminHandle: 'tommaso', appPrincipal: app }
  const author = { principal: app, profile: 'tommaso' }
  const now = Date.parse('2026-04-04T10:00:00Z')
  const claimed = { state: 'claimed', owner: app, by: `${app}+tommaso`, for: `${app}+dev` }
  const check = (actor, expiry) =>
    mayPublishFrom({ by: author, task: { ...claimed, claim: { actor, until: new Date(expiry).toISOString() } } }, productionFacts, now)
  assert.equal(check(claimed.for, now + 60_000), true)
  assert.equal(check(claimed.for, now), false)
  assert.equal(check(`${app}+other`, now + 60_000), false)
  assert.equal(mayPublishFrom({ by: author, task: null }, productionFacts, now), true)
  assert.equal(mayPublishFrom({ by: author, task: null, deleted: true }, productionFacts, now), false)
})
