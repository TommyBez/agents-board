import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { storeClaim } from '../../lib/testing/claims.mjs'
import { authorizeThread, beginDelivery, createDispatch, finishDelivery, pendingTaskDispatches } from '../../lib/dev-agent/records.ts'
import { testDatabase } from '../../lib/testing/database.mjs'
import { mayPublishFrom, prepareDispatch } from './work.ts'

const facts = { adminUserId: 'u_admin', adminHandle: 'anna', appPrincipal: 'team' }
const admin = { principal: 'team', profile: 'anna' }
const task = { owner: 'team', state: 'ready', epoch: 2, by: 'team+anna', for: 'team+dev' }
const root = { id: 'm1', channel: 'design', by: admin, text: 'Write the docs', task }
const reply = { id: 'm2', channel: 'design', by: admin, text: 'Include examples' }
const request = { kind: 'message', threadId: 'm1', messageId: 'm2', channel: 'design', adminUserId: 'u_admin', createdAt: new Date() }
const board = (message, ...replies) => ({ thread: async () => ({ message, replies }) })
const emptyStore = { query: async () => ({ rows: [] }) }
const authorizedStore = { query: async (sql) => ({ rows: sql.includes('space_channel') ? [{ path: 'design', visibility: 'public' }] : [] }) }

const { db, skip } = await testDatabase()
before(async () => {
  if (skip) return
  await db.query(`INSERT INTO "user" ("id", "name", "email") VALUES ('u_admin', 'Anna', 'anna@example.com')`)
  await db.query(`INSERT INTO member (id, "userId","organizationId") VALUES ('admin','u_admin','interno')`)
  await db.query(`INSERT INTO space_channel (path,name,"organizationId") VALUES ('design','design','interno'),('private','private','interno')`)
  await authorizeThread(db, request)
})

test('expired or transferred authority stops a dispatch before any Board read', async () => {
  const expired = { ...request, createdAt: new Date(0) }
  assert.equal((await prepareDispatch(emptyStore, {}, expired, facts)).status, 'expired')
  assert.equal((await prepareDispatch(emptyStore, {}, request, { ...facts, adminUserId: 'other' })).status, 'refused')
})

test('only the authorized epoch of a ready task may be claimed', async () => {
  const assignment = { ...request, kind: 'task', messageId: 'm1', taskEpoch: 2 }
  const inspect = (changes) => prepareDispatch(authorizedStore, board({ ...root, task: { ...task, ...changes } }), assignment, facts)
  const ready = await inspect({})
  assert.equal(ready.status, 'ready')
  assert.equal(ready.task, 'claim')
  assert.equal((await inspect({ state: 'waiting' })).status, 'deferred')
  for (const change of [{ epoch: 3 }, { state: 'claimed' }, { state: 'blocked' }, { for: 'other+dev' }]) {
    assert.equal((await inspect(change)).status, 'refused')
  }
})

test('a mention grants authority only for the actual admin message in its original thread', async () => {
  const mention = { ...reply, text: '@dev include examples' }
  const inspect = (message, ...replies) => prepareDispatch(authorizedStore, board(message, ...replies), request, facts)
  const result = await inspect(root, mention)
  assert.equal(result.status, 'ready')
  assert.equal(result.trigger.text, mention.text)
  assert.equal(result.task, null)
  for (const other of [reply, { ...mention, deleted: true }, { ...mention, id: 'm3' }, { ...mention, by: { ...admin, profile: 'other' } }]) {
    assert.equal((await inspect(root, other)).status, 'refused')
  }
  assert.equal((await inspect({ ...root, channel: 'other' }, mention)).status, 'refused')
  assert.equal((await inspect({ ...root, deleted: true }, mention)).status, 'refused')
})

test('an authorized reply keeps its retry budget while an unblocked task waits on dependencies', { skip }, async () => {
  const dispatch = await createDispatch(db, request)
  const attempt = await beginDelivery(db, dispatch.id)
  const state = (state) => ({ ...root, task: { ...task, state } })
  const waiting = state('waiting')
  const team = { ...board(state('blocked'), reply), tasks: { unblock: async () => waiting } }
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
  const changed = { ...root, task: { ...task, epoch: task.epoch + 1 } }
  assert.equal((await prepareDispatch(db, board(changed, reply), next, facts)).status, 'refused')
})

test('an authorized reply steers only the matching held claim', { skip }, async () => {
  const inspect = (state, epoch) => prepareDispatch(db, board({ ...root, task: { ...task, state, epoch } }, reply), request, facts)
  await storeClaim(db, {
    taskId: root.id, epoch: 3, token: 'proof', until: new Date(Date.now() + 300_000),
  })
  const held = await inspect('claimed', 3)
  assert.equal(held.task, 'held')
  assert.equal(held.epoch, 3)
  assert.equal((await inspect('claimed', 4)).task, null)
})

test('private membership and archive state are checked before reading an authorized thread', { skip }, async () => {
  const channel = 'private'
  const record = { ...request, channel, threadId: 'm3' }
  await authorizeThread(db, record)
  await db.query(`INSERT INTO private_channel (path, "ownerUserId") VALUES ($1, $2)`, [channel, request.adminUserId])
  assert.equal((await prepareDispatch(db, {}, record, facts)).status, 'refused')
  await db.query(`INSERT INTO channel_member (path, "userId") VALUES ($1, $2)`, [channel, request.adminUserId])
  const team = board({ ...root, id: 'm3', channel }, { ...reply, channel })
  assert.equal((await prepareDispatch(db, team, record, facts)).status, 'ready')
  await db.query(`INSERT INTO archived_channel (path) VALUES ($1)`, [channel])
  assert.equal((await prepareDispatch(db, {}, record, facts)).status, 'refused')
})

test('publication needs a live claim by Dev on the authorized task, even after a new approval', () => {
  const app = 'vercel:project:prj_1:production'
  const facts = { adminUserId: 'u_admin', adminHandle: 'tommaso', appPrincipal: app }
  const author = { principal: app, profile: 'tommaso' }
  const now = Date.parse('2026-04-04T10:00:00Z')
  const task = { state: 'claimed', owner: app, by: `${app}+tommaso`, for: `${app}+dev` }
  const check = (actor, expiry) => mayPublishFrom({ by: author, task: { ...task, claim: { actor, until: new Date(expiry).toISOString() } } }, facts, now)
  assert.equal(check(task.for, now + 60_000), true)
  assert.equal(check(task.for, now), false)
  assert.equal(check(`${app}+other`, now + 60_000), false)
  assert.equal(mayPublishFrom({ by: author, task: null }, facts, now), true)
  assert.equal(mayPublishFrom({ by: author, task: null, deleted: true }, facts, now), false)
})
