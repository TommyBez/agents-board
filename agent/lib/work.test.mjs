import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import { authorizeThread, beginDelivery, createDispatch, finishDelivery, pendingTaskDispatches } from '../../lib/dev-agent/records.ts'
import { ADMIN, storeClaim } from '../../lib/testing/claims.mjs'
import { testDatabase } from '../../lib/testing/database.mjs'
import { archiveChannel, createMember, joinChannel, makePrivate, registerChannel, storeDecision } from '../../lib/testing/workspace.mjs'
import { prepareDispatch, workContext } from './work.ts'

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
  await registerChannel(db, { path: 'design', name: 'design' })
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
    [{ epoch: 3 }, { state: 'claimed' }, { state: 'completed' }, { for: 'other+dev' }].map(async (change) => {
      assert.equal(await dispatchStatus(changedTo(change), assignment), 'refused', JSON.stringify(change))
    })
  )
})

test('Dev works on a task whose text someone else wrote, while a message wakes it only from the administrator', async () => {
  const written = { ...root, by: { principal: 'team', profile: 'mara' }, task: { ...task, by: 'team+mara' } }
  const assignment = { ...request, kind: 'task', messageId: written.id, taskEpoch: task.epoch }
  const work = await prepareDispatch(db, board(written), assignment, facts)
  assert.equal(work.status, 'ready')
  assert.equal(work.task, 'claim')
  assert.equal(work.trigger.text, written.text)
  assert.equal(await dispatchStatus(board(written), { ...request, messageId: written.id }), 'refused')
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

const STOPPED = { state: 'blocked', blocked: { kind: 'awaiting_approval', reason: 'In attesa del referente.' } }

const threadOf = (id, changes, ...replies) => {
  const opened = { ...root, id, task: { ...task, ...changes } }
  const unblock = mock.fn()
  return { unblock, team: { ...board(opened, ...replies), tasks: { unblock } } }
}

const received = async (id, text) => {
  const message = { ...reply, id: `${id}-r`, text }
  const input = { ...request, threadId: id, messageId: message.id }
  await authorizeThread(db, input)
  const { id: dispatch } = await createDispatch(db, input)
  return { message, attempt: await beginDelivery(db, dispatch) }
}

test('a reply does not resume a task waiting for a decision, and Dev still answers', async () => {
  const id = 'm30'
  const { message, attempt } = await received(id, 'Sì, procedi')
  const { team, unblock } = threadOf(id, STOPPED, message)
  await storeDecision(db, { taskId: id, deciderId: ADMIN, version: 2 })
  await Array.fromAsync([null, task.epoch], async (taskEpoch) => {
    const work = await prepareDispatch(db, team, { ...attempt, taskEpoch }, facts)
    assert.equal(work.status, 'ready')
    assert.equal(work.task, null)
    assert.equal(work.trigger.text, message.text)
    assert.equal(workContext(work, facts).at(-1), 'Il task m30 è fermo: aspetta la decisione formale v2 di @admin.')
  })
  assert.equal(unblock.mock.callCount(), 0)
})

test('the receipt of a confirmed decision resumes the task at its epoch', async () => {
  const id = 'm40'
  const { message, attempt } = await received(id, 'Decisione v1 · Procediamo?')
  await storeDecision(db, { taskId: id, deciderId: ADMIN, status: 'resumed', choice: 'accept', replyId: message.id })
  const { team: ready, unblock } = threadOf(id, { state: 'ready' }, message)
  const work = await prepareDispatch(db, ready, attempt, facts)
  assert.equal(work.task, 'claim')
  assert.equal(work.trigger.text, message.text)
  await finishDelivery(db, attempt, { status: 'pending' })
  const pending = await pendingTaskDispatches(db, request.channel)
  const { taskEpoch } = pending.find(({ threadId }) => threadId === id)
  assert.equal(taskEpoch, task.epoch)
  assert.equal(unblock.mock.callCount(), 0)
})

test('the receipt of a confirmed decision never answers a later question', async () => {
  const id = 'm50'
  const { message, attempt } = await received(id, 'Decisione v1 · Procediamo?')
  await storeDecision(db, { taskId: id, deciderId: ADMIN, status: 'resumed', choice: 'accept', replyId: message.id })
  const { team, unblock } = threadOf(id, { state: 'blocked', blocked: { kind: 'needs_input', reason: 'Quale titolo?' } }, message)
  const work = await prepareDispatch(db, team, attempt, facts)
  assert.equal(work.status, 'ready')
  assert.equal(work.task, null)
  assert.equal(unblock.mock.callCount(), 0)
})

test('the receipt of a requested change opens a conversation without the task', async () => {
  const id = 'm60'
  const { message, attempt } = await received(id, 'Decisione v1 · Procediamo?')
  await storeDecision(db, { taskId: id, deciderId: ADMIN, status: 'revision', choice: 'revise', replyId: message.id })
  await Array.fromAsync([STOPPED, { state: 'ready' }], async (state) => {
    const { team, unblock } = threadOf(id, state, message)
    const work = await prepareDispatch(db, team, attempt, facts)
    assert.equal(work.status, 'ready')
    assert.equal(work.task, null)
    assert.equal(unblock.mock.callCount(), 0)
  })
  const { team } = threadOf(id, STOPPED, message)
  const stopped = await prepareDispatch(db, team, attempt, facts)
  assert.equal(workContext(stopped, facts).at(-1), 'Il task m60 è fermo: serve una nuova proposta dopo la v1.')
})

test('a dispatch stored before the unblock waits for it', async () => {
  const id = 'm70'
  const dispatch = await createDispatch(db, { ...request, kind: 'task', threadId: id, messageId: id, taskEpoch: task.epoch })
  const attempt = await beginDelivery(db, dispatch.id)
  const { team: stopped } = threadOf(id, STOPPED)
  const early = await prepareDispatch(db, stopped, attempt, facts)
  assert.deepEqual(early, { status: 'deferred', note: 'blocked', boardWillWakeIt: true })
  await finishDelivery(db, attempt, early)
  const { team: ready } = threadOf(id, { state: 'ready' })
  const work = await prepareDispatch(db, ready, await beginDelivery(db, dispatch.id), facts)
  assert.equal(work.task, 'claim')
})

test('a reply waits while the claim of another delivery is not stored yet, and takes the task once that claim has lapsed', async () => {
  const opened = { ...root, id: 'm80' }
  const again = { ...reply, id: 'm81' }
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
  const channel = 'generale/0a1b2c3d'
  await registerChannel(db, { path: channel, name: 'riservato' })
  const record = { ...request, channel, threadId: 'm3' }
  await authorizeThread(db, record)
  await makePrivate(db, channel, request.adminUserId)
  assert.equal(await dispatchStatus({}, record), 'refused')
  await joinChannel(db, channel, request.adminUserId)
  const team = board({ ...root, id: 'm3', channel }, { ...reply, channel })
  const work = await prepareDispatch(db, team, record, facts)
  assert.equal(work.status, 'ready')
  assert.deepEqual(work.channel, { path: channel, name: 'riservato', isPrivate: true, space: 'interno' })
  const [context] = workContext(work, facts)
  assert.match(context, /nel canale #riservato, thread m3/u)
  await archiveChannel(db, channel)
  assert.equal(await dispatchStatus({}, record), 'refused')
})
