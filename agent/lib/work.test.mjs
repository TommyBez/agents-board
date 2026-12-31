import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import { beginDelivery, finishDelivery, handTask, pendingTaskDispatches, recordMessage } from '../../lib/dev-agent/records.ts'
import { INTERNAL } from '../../lib/spaces/identity.ts'
import { setLevel } from '../../lib/spaces/internal-agents.ts'
import { ADMIN, storeClaim } from '../../lib/testing/claims.mjs'
import {
  archiveChannel,
  createMember,
  joinChannel,
  makePrivate,
  registerChannel,
  reinstate,
  storeDecision,
  suspend,
  testWorkspace,
} from '../../lib/testing/workspace.mjs'
import { prepareDispatch, workContext } from './work.ts'

const admin = { principal: 'team', profile: 'admin' }
const task = { owner: 'team', state: 'ready', epoch: 2, by: 'team+admin', for: 'team+dev' }
const root = { id: 'm1', channel: 'design', by: admin, text: 'Write the docs', task }
const reply = { id: 'm2', channel: 'design', by: admin, text: 'Include examples' }
const request = {
  kind: 'message',
  threadId: 'm1',
  messageId: 'm2',
  channel: 'design',
  taskEpoch: null,
  userId: ADMIN,
  createdAt: new Date(),
}
const board = (message, ...replies) => ({ me: () => ({ principal: 'team' }), thread: () => ({ message, replies }) })
const changedTo = (changes) => board({ ...root, task: { ...task, ...changes } })

const { db } = await testWorkspace({ channels: ['design'] })
const dispatchStatus = async (team, record) => {
  const { status } = await prepareDispatch(db, team, record)
  return status
}

before(async () => {
  await createMember(db, 'admin')
  await createMember(db, 'mara')
})

test('an expired dispatch stops before any Board read', async () => {
  assert.equal(await dispatchStatus({}, { ...request, createdAt: new Date(0) }), 'expired')
})

test('a delivery is refused when its person can no longer give work or read the channel', async () => {
  const noLongerGives = { status: 'refused', note: 'The person who gave you this work can no longer give you work in this space.' }
  const noLongerReads = { status: 'refused', note: 'The person who gave you this work can no longer read this channel.' }
  assert.deepEqual(await prepareDispatch(db, {}, { ...request, userId: 'user-mara' }), noLongerGives)
  await setLevel(db, INTERNAL, 'dev', 'team')
  const given = await prepareDispatch(db, board({ ...root, task: undefined }, reply), { ...request, userId: 'user-mara' })
  assert.deepEqual(given.giver, { userId: 'user-mara', handle: 'mara' })
  await setLevel(db, INTERNAL, 'dev', 'administrator')
  await suspend(db, ADMIN)
  assert.deepEqual(await prepareDispatch(db, {}, request), noLongerReads)
  await reinstate(db, ADMIN)
  assert.deepEqual(await prepareDispatch(db, {}, { ...request, channel: 'elsewhere' }), noLongerReads)
})

test('only the authorized epoch of a ready task may be claimed', async () => {
  const assignment = { ...request, kind: 'task', messageId: 'm1', taskEpoch: 2 }
  const ready = await prepareDispatch(db, changedTo({}), assignment)
  assert.equal(ready.status, 'ready')
  assert.equal(ready.task, 'claim')
  assert.equal(await dispatchStatus(changedTo({ state: 'waiting' }), assignment), 'deferred')
  const claimUntil = (until) => changedTo({ state: 'claimed', claim: { actor: task.for, until: new Date(until).toISOString() } })
  const lapsed = await prepareDispatch(db, claimUntil(Date.now() - 1), assignment)
  assert.equal(lapsed.task, 'claim')
  assert.equal(await dispatchStatus(claimUntil(Date.now() + 60_000), assignment), 'refused')
  await Promise.all(
    [{ epoch: 3 }, { state: 'claimed' }, { state: 'completed' }, { for: 'other+dev' }].map(async (change) => {
      assert.equal(await dispatchStatus(changedTo(change), assignment), 'refused', JSON.stringify(change))
    })
  )
})

test('Dev works on a task whose text someone else wrote', async () => {
  const written = { ...root, by: { principal: 'team', profile: 'mara' }, task: { ...task, by: 'team+mara' } }
  const work = await prepareDispatch(db, board(written), { ...request, kind: 'task', messageId: written.id, taskEpoch: task.epoch })
  assert.equal(work.status, 'ready')
  assert.equal(work.task, 'claim')
  assert.equal(work.trigger.text, written.text)
  assert.deepEqual(workContext(work), [
    'Space Internal, channel #design (Read by the whole Team), thread m1.',
    '@admin gave you task m1: its text is the message that follows. It is already claimed in your name. If you already worked on it, reread the thread and pick up from there.',
  ])
})

test('a delivery is refused when its message or its thread is gone', async () => {
  const opened = { ...root, id: 'm10' }
  const record = { ...request, threadId: opened.id }
  const result = await prepareDispatch(db, board(opened, reply), record)
  assert.equal(result.status, 'ready')
  assert.equal(result.trigger.text, reply.text)
  assert.equal(result.task, null)
  await Promise.all(
    [
      [opened, { ...reply, deleted: true }],
      [opened, { ...reply, id: 'm3' }],
      [{ ...opened, channel: 'other' }, reply],
      [{ ...opened, deleted: true }, reply],
    ].map(async ([message, answer]) => {
      assert.equal(await dispatchStatus(board(message, answer), record), 'refused', JSON.stringify([message, answer]))
    })
  )
})

test('an authorized reply keeps its retry budget while an unblocked task waits on dependencies', async () => {
  const dispatch = await recordMessage(db, request)
  const attempt = await beginDelivery(db, dispatch.id)
  const rootIn = (state) => ({ ...root, task: { ...task, state } })
  const waiting = rootIn('waiting')
  const team = { ...board(rootIn('blocked'), reply), tasks: { unblock: () => waiting } }
  const decision = await prepareDispatch(db, team, attempt)
  assert.equal(decision.status, 'deferred')
  await finishDelivery(db, attempt, decision)
  const [pending] = await pendingTaskDispatches(db, request.channel)
  assert.equal(pending.id, dispatch.id)
  assert.equal(pending.attempts, 0)
  assert.equal(pending.taskEpoch, task.epoch)

  const next = await beginDelivery(db, pending.id)
  const ready = await prepareDispatch(db, board(root, reply), next)
  assert.equal(ready.task, 'claim')
  assert.equal(ready.trigger.text, reply.text)
  assert.equal(workContext(ready).at(-1), 'Message m2 from @admin. Task m1 is already claimed in your name.')
  const reassigned = { ...root, task: { ...task, for: 'other+dev' } }
  assert.equal(await dispatchStatus(board(reassigned, reply), next), 'refused')
})

test('a second reply to a blocked task steers the turn that the first one resumed', async () => {
  const opened = { ...root, id: 'm20' }
  const again = { ...reply, id: 'm21' }
  const second = { ...request, threadId: opened.id, messageId: again.id }
  const dispatch = await recordMessage(db, second)
  const attempt = await beginDelivery(db, dispatch.id)
  const rootIn = (state, epoch) => ({ ...opened, task: { ...task, state, epoch } })
  const claimed = rootIn('claimed', task.epoch + 1)
  await storeClaim(db, { taskId: opened.id, epoch: task.epoch + 1, token: 'first', until: new Date(Date.now() + 300_000) })
  const readBlocked = { ...board(rootIn('blocked', task.epoch), again), tasks: { unblock: () => claimed } }
  const { status, task: held, epoch } = await prepareDispatch(db, readBlocked, attempt)
  assert.deepEqual({ status, held, epoch }, { status: 'ready', held: 'held', epoch: task.epoch + 1 })

  const retried = await prepareDispatch(db, board(claimed, again), { ...attempt, taskEpoch: task.epoch })
  assert.equal(retried.task, 'held')
  const released = await prepareDispatch(db, board(rootIn('ready', task.epoch + 1), again), { ...attempt, taskEpoch: task.epoch })
  assert.equal(released.task, 'claim')
  const blockedAgain = await prepareDispatch(db, board(rootIn('blocked', task.epoch + 1), again), { ...attempt, taskEpoch: task.epoch })
  assert.equal(blockedAgain.status, 'ready')
  assert.equal(blockedAgain.task, null)
})

const STOPPED = { state: 'blocked', blocked: { kind: 'awaiting_approval', reason: 'Waiting for the contact.' } }

const threadOf = (id, changes, ...replies) => {
  const opened = { ...root, id, task: { ...task, ...changes } }
  const unblock = mock.fn()
  return { unblock, team: { ...board(opened, ...replies), tasks: { unblock } } }
}

const received = async (id, text) => {
  const message = { ...reply, id: `${id}-r`, text }
  const input = { ...request, threadId: id, messageId: message.id }
  const { id: dispatch } = await recordMessage(db, input)
  return { message, attempt: await beginDelivery(db, dispatch) }
}

test('a reply does not resume a task waiting for a decision, and Dev still answers', async () => {
  const id = 'm30'
  const { message, attempt } = await received(id, 'Yes, proceed')
  const { team, unblock } = threadOf(id, STOPPED, message)
  await storeDecision(db, { taskId: id, deciderId: ADMIN, version: 2 })
  await Array.fromAsync([null, task.epoch], async (taskEpoch) => {
    const work = await prepareDispatch(db, team, { ...attempt, taskEpoch })
    assert.equal(work.status, 'ready')
    assert.equal(work.task, null)
    assert.equal(work.trigger.text, message.text)
    assert.equal(
      workContext(work).at(-1),
      'Message m30-r from @admin. Task m30 is waiting for a formal decision, and this message does not restart it.'
    )
  })
  assert.equal(unblock.mock.callCount(), 0)
})

test('the receipt of a confirmed decision resumes the task at its epoch', async () => {
  const id = 'm40'
  const { message, attempt } = await received(id, 'Decision v1 · Shall we go ahead?')
  await storeDecision(db, { taskId: id, deciderId: ADMIN, status: 'resumed', choice: 'accept', replyId: message.id })
  const { team: ready, unblock } = threadOf(id, { state: 'ready' }, message)
  const work = await prepareDispatch(db, ready, attempt)
  assert.equal(work.task, 'claim')
  assert.equal(work.trigger.text, message.text)
  assert.equal(
    workContext({ ...work, giver: { userId: 'user-mara', handle: 'mara' } }).at(-1),
    '@admin replied to the decision you requested for task m40. The task is already claimed in your name. You are working on behalf of @mara.'
  )
  await finishDelivery(db, attempt, { status: 'pending' })
  const pending = await pendingTaskDispatches(db, request.channel)
  const { taskEpoch } = pending.find(({ threadId }) => threadId === id)
  assert.equal(taskEpoch, task.epoch)
  assert.equal(unblock.mock.callCount(), 0)
})

test('the receipt of a confirmed decision never answers a later question', async () => {
  const id = 'm50'
  const { message, attempt } = await received(id, 'Decision v1 · Shall we go ahead?')
  await storeDecision(db, { taskId: id, deciderId: ADMIN, status: 'resumed', choice: 'accept', replyId: message.id })
  const { team, unblock } = threadOf(id, { state: 'blocked', blocked: { kind: 'needs_input', reason: 'Which title?' } }, message)
  const work = await prepareDispatch(db, team, attempt)
  assert.equal(work.status, 'ready')
  assert.equal(work.task, null)
  assert.equal(workContext(work).at(-1), 'Message m50-r from @admin. You are working on behalf of @admin.')
  assert.equal(unblock.mock.callCount(), 0)
})

test('the receipt of a requested change opens a conversation without the task', async () => {
  const id = 'm60'
  const { message, attempt } = await received(id, 'Decision v1 · Shall we go ahead?')
  await storeDecision(db, { taskId: id, deciderId: ADMIN, status: 'revision', choice: 'revise', replyId: message.id })
  await Array.fromAsync([STOPPED, { state: 'ready' }], async (state) => {
    const { team, unblock } = threadOf(id, state, message)
    const work = await prepareDispatch(db, team, attempt)
    assert.equal(work.status, 'ready')
    assert.equal(work.task, null)
    assert.equal(unblock.mock.callCount(), 0)
  })
  const { team } = threadOf(id, STOPPED, message)
  const stopped = await prepareDispatch(db, team, attempt)
  assert.equal(
    workContext(stopped).at(-1),
    '@admin requested changes to the decision on task m60. Propose a new version or withdraw it with task_request_decision. You are working on behalf of @admin.'
  )
  const comment = { ...message, id: 'm61', text: 'Are you there?' }
  const { team: commented } = threadOf(id, STOPPED, message, comment)
  const later = await prepareDispatch(db, commented, { ...attempt, messageId: comment.id })
  assert.equal(workContext(later).at(-1), 'Message m61 from @admin. Task m60 is stopped: it needs a new proposal after v1.')
})

test('a dispatch stored before the unblock waits for it', async () => {
  const id = 'm70'
  const dispatch = await handTask(db, { userId: ADMIN, taskId: id, channel: request.channel, taskEpoch: task.epoch })
  const attempt = await beginDelivery(db, dispatch.id)
  const { team: stopped } = threadOf(id, STOPPED)
  const early = await prepareDispatch(db, stopped, attempt)
  assert.deepEqual(early, { status: 'deferred', note: 'blocked', boardWillWakeIt: true })
  await finishDelivery(db, attempt, early)
  const { team: ready } = threadOf(id, { state: 'ready' })
  const work = await prepareDispatch(db, ready, await beginDelivery(db, dispatch.id))
  assert.equal(work.task, 'claim')
})

test('a reply waits while the claim of another delivery is not stored yet, and takes the task once that claim has lapsed', async () => {
  const opened = { ...root, id: 'm80' }
  const again = { ...reply, id: 'm81' }
  const record = { ...request, threadId: opened.id, messageId: again.id }
  const claimedUntil = (until) => ({
    ...opened,
    task: { ...task, state: 'claimed', epoch: task.epoch + 1, claim: { actor: task.for, until: new Date(until).toISOString() } },
  })
  const claiming = board(claimedUntil(Date.now() + 60_000), again)
  const resuming = { ...record, taskEpoch: task.epoch }
  assert.equal(await dispatchStatus(claiming, record), 'deferred')
  assert.equal(await dispatchStatus(claiming, resuming), 'deferred')
  const lost = await prepareDispatch(db, board(claimedUntil(Date.now() - 1), again), resuming)
  assert.equal(lost.task, 'claim')
})

test('an authorized reply steers only the matching held claim', async () => {
  const inspect = async (state, epoch) => await prepareDispatch(db, board({ ...root, task: { ...task, state, epoch } }, reply), request)
  await storeClaim(db, {
    taskId: root.id,
    epoch: 3,
    token: 'proof',
    until: new Date(Date.now() + 300_000),
  })
  const held = await inspect('claimed', 3)
  assert.equal(held.task, 'held')
  assert.equal(held.epoch, 3)
  assert.equal(workContext(held).at(-1), 'Message m2 from @admin. It concerns task m1.')
  const superseded = await inspect('claimed', 4)
  assert.equal(superseded.status, 'deferred')
})

test('private membership and archive state are checked before reading an authorized thread', async () => {
  const channel = 'general/0a1b2c3d'
  await registerChannel(db, { path: channel, name: 'confidential' })
  const record = { ...request, channel, threadId: 'm3' }
  await makePrivate(db, channel, request.userId)
  assert.equal(await dispatchStatus({}, record), 'refused')
  await joinChannel(db, channel, request.userId)
  const team = board({ ...root, id: 'm3', channel }, { ...reply, channel })
  const work = await prepareDispatch(db, team, record)
  assert.equal(work.status, 'ready')
  assert.deepEqual(work.place, {
    path: channel,
    name: 'confidential',
    isPrivate: true,
    space: 'internal',
    organizationId: INTERNAL,
    spaceName: 'Internal',
  })
  assert.deepEqual(workContext(work), ['Space Internal, channel #confidential (Private · admin), thread m3.', 'Message m2 from @admin.'])
  await archiveChannel(db, channel)
  assert.equal(await dispatchStatus({}, record), 'refused')
})
