import assert from 'node:assert/strict'
import { test } from 'node:test'

import { authorizeThread, beginDelivery, createDispatch, finishDelivery, pendingTaskDispatches } from '../../lib/dev-agent/records.ts'
import { ADMIN, storeClaim } from '../../lib/testing/claims.mjs'
import { testDatabase } from '../../lib/testing/database.mjs'
import { archiveChannel, createMember, joinChannel, makePrivate, registerChannels } from '../../lib/testing/workspace.mjs'
import { prepareDispatch } from './work.ts'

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
const rootWith = (changes, id = root.id) => ({ ...root, id, task: { ...task, ...changes } })
const changedTo = (changes) => board(rootWith(changes))
const claimedUntil = (until) => ({ state: 'claimed', claim: { actor: task.for, until: new Date(until).toISOString() } })

const { db } = await testDatabase()
await createMember(db, 'admin')
await registerInternalChannels(db, ['design', 'private'])
await authorizeThread(db, request)
const prepare = async (team, record, admins = facts) => await prepareDispatch({ db, team, record, facts: admins })
const dispatchStatus = async (team, record, admins) => {
  const { status } = await prepare(team, record, admins)
  return status
}

test('expired or transferred authority stops a dispatch before any Board read', async () => {
  const expired = { ...request, createdAt: new Date(0) }
  assert.equal(await dispatchStatus({}, expired), 'expired')
  assert.equal(await dispatchStatus({}, request, { ...facts, adminUserId: 'other' }), 'refused')
})

test('only the authorized epoch of a ready task may be claimed', async () => {
  const assignment = { ...request, kind: 'task', messageId: 'm1', taskEpoch: 2 }
  const claim = { status: 'ready', task: 'claim' }
  assert.partialDeepStrictEqual(await prepare(changedTo({}), assignment), claim)
  assert.partialDeepStrictEqual(await prepare(changedTo(claimedUntil(Date.now() - 1)), assignment), claim)
  assert.equal(await dispatchStatus(changedTo({ state: 'waiting' }), assignment), 'deferred')
  const others = [{ epoch: 3 }, { state: 'claimed' }, claimedUntil(Date.now() + 60_000), { state: 'blocked' }, { for: 'other+dev' }]
  await Array.fromAsync(others, async (change) => {
    assert.equal(await dispatchStatus(changedTo(change), assignment), 'refused', JSON.stringify(change))
  })
})

test('a mention grants authority only for the actual admin message in its original thread', async () => {
  const opened = { ...root, id: 'm10' }
  const mention = { ...reply, text: '@dev include examples' }
  const record = { ...request, threadId: opened.id }
  const granted = await prepare(board(opened, mention), record)
  assert.partialDeepStrictEqual(granted, { status: 'ready', trigger: { text: mention.text }, task: null })
  const others = [
    [opened, reply],
    [opened, { ...mention, deleted: true }],
    [opened, { ...mention, id: 'm3' }],
    [opened, { ...mention, by: { ...admin, profile: 'other' } }],
    [{ ...opened, channel: 'other' }, mention],
    [{ ...opened, deleted: true }, mention],
  ]
  await Array.fromAsync(others, async (thread) => {
    assert.equal(await dispatchStatus(board(...thread), record), 'refused', JSON.stringify(thread))
  })
})

test('an authorized reply keeps its retry budget while an unblocked task waits on dependencies', async () => {
  const dispatch = await createDispatch(db, request)
  const attempt = await beginDelivery(db, dispatch.id)
  const team = { ...board(rootWith({ state: 'blocked' }), reply), tasks: { unblock: () => rootWith({ state: 'waiting' }) } }
  const decision = await prepare(team, attempt)
  assert.equal(decision.status, 'deferred')
  await finishDelivery(db, attempt, decision)
  const [pending] = await pendingTaskDispatches(db, request.channel)
  assert.partialDeepStrictEqual(pending, { id: dispatch.id, attempts: 0, taskEpoch: task.epoch })

  const next = await beginDelivery(db, pending.id)
  assert.partialDeepStrictEqual(await prepare(board(root, reply), next), { task: 'claim', trigger: { text: reply.text } })
  assert.equal(await dispatchStatus(board(rootWith({ for: 'other+dev' }), reply), next), 'refused')
})

test('a second reply to a blocked task steers the turn that the first one resumed', async () => {
  const thread = 'm20'
  const epoch = task.epoch + 1
  const again = { ...reply, id: 'm21' }
  const second = { ...request, threadId: thread, messageId: again.id }
  await authorizeThread(db, second)
  const dispatch = await createDispatch(db, second)
  const attempt = await beginDelivery(db, dispatch.id)
  await storeClaim(db, { taskId: thread, epoch, token: 'first', until: new Date(Date.now() + 300_000) })
  const claimed = rootWith({ state: 'claimed', epoch }, thread)
  const readBlocked = { ...board(rootWith({ state: 'blocked' }, thread), again), tasks: { unblock: () => claimed } }
  assert.partialDeepStrictEqual(await prepare(readBlocked, attempt), { status: 'ready', task: 'held', epoch })

  const retried = async (message) => await prepare(board(message, again), { ...attempt, taskEpoch: task.epoch })
  assert.partialDeepStrictEqual(await retried(claimed), { task: 'held' })
  assert.partialDeepStrictEqual(await retried(rootWith({ epoch }, thread)), { task: 'claim' })
  assert.partialDeepStrictEqual(await retried(rootWith({ state: 'blocked', epoch }, thread)), { status: 'ready', task: null })
})

test('a reply waits while the claim of another delivery is not stored yet, and takes the task once that claim has lapsed', async () => {
  const again = { ...reply, id: 'm31' }
  const record = { ...request, threadId: 'm30', messageId: again.id }
  await authorizeThread(db, record)
  const claimedElsewhere = (until) => board(rootWith({ ...claimedUntil(until), epoch: task.epoch + 1 }, record.threadId), again)
  const claiming = claimedElsewhere(Date.now() + 60_000)
  const resuming = { ...record, taskEpoch: task.epoch }
  assert.equal(await dispatchStatus(claiming, record), 'deferred')
  assert.equal(await dispatchStatus(claiming, resuming), 'deferred')
  assert.partialDeepStrictEqual(await prepare(claimedElsewhere(Date.now() - 1), resuming), { task: 'claim' })
})

test('an authorized reply steers only the matching held claim', async () => {
  await storeClaim(db, { taskId: root.id, epoch: 3, token: 'proof', until: new Date(Date.now() + 300_000) })
  assert.partialDeepStrictEqual(await prepare(board(rootWith({ state: 'claimed', epoch: 3 }), reply), request), { task: 'held', epoch: 3 })
  assert.partialDeepStrictEqual(await prepare(board(rootWith({ state: 'claimed', epoch: 4 }), reply), request), { status: 'deferred' })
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
