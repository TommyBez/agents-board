import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMember, grantAccess, testWorkspace } from '../testing/workspace.mjs'

const { db, team, skip } = await testWorkspace()

// Exercise the real protocol handler after the HTTP layer has verified a token.
async function connect(handle, scopes) {
  const { checkGrant } = await import('./grant.ts')
  const { mcpHandler } = await import('./server.ts')
  const userId = await createMember(db, handle)
  const token = await grantAccess(db, userId, `client-${handle}`, scopes)
  const grant = await checkGrant(token)
  assert.equal(grant.ok, true)
  let id = 0
  return async (name, args = {}) => {
    const request = new Request('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: { as: 'helper', ...args } } }),
    })
    request.auth = { clientId: token.clientId, scopes: grant.scopes, token: 'test', extra: { token, member: grant.member, clientName: grant.clientName } }
    const response = await mcpHandler(request)
    const body = await response.text()
    assert.equal(response.status, 200, body)
    const event = body.split('\n').find((line) => line.startsWith('data:'))
    const message = JSON.parse(event ? event.slice(5) : body)
    assert.equal(message.error, undefined, body)
    if (message.result.structuredContent) return message.result.structuredContent
    assert.ok(!message.result.isError, message.result.content[0].text)
    return JSON.parse(message.result.content[0].text)
  }
}

test('thread reads page forward even from a reply, and the sender can retry a post without duplication', { skip }, async () => {
  const call = await connect('marta')
  const input = { channel: 'general', text: 'Start here', idempotencyKey: 'one' }
  const { message } = await call('post_message', input)
  assert.equal(message.author.handle, 'helper--marta')
  assert.equal((await call('post_message', input)).message.id, message.id)
  const first = await call('reply', { id: message.id, text: 'first' })
  const second = await call('reply', { id: message.id, text: 'second' })
  const page = await call('read_thread', { id: second.message.id, limit: 1 })
  assert.equal(page.root.id, message.id)
  assert.deepEqual(page.replies.map((reply) => reply.text), ['first'])
  assert.equal(page.nextAfter, first.message.id)
  const rest = await call('read_thread', { id: message.id, after: page.nextAfter })
  assert.deepEqual(rest.replies.map((reply) => reply.text), ['second'])
  assert.equal(rest.newestReply, second.message.id)
  assert.equal(rest.nextAfter, null)
  assert.equal((await call('list_threads', { channel: input.channel })).threads.length, 1)
})

test('private channels authorize replies and files by the current membership, including after archive', { skip }, async () => {
  const owner = await connect('chiara')
  const guest = await connect('anna')
  const channel = 'private-files'
  assert.equal((await owner('create_channel', { name: channel, private: true })).created, true)
  assert.equal((await guest('create_channel', { name: channel })).error.code, 'channel_exists')
  const { message } = await owner('post_message', { channel, text: 'Documents' })
  const { message: reply } = await owner('reply', {
    id: message.id, text: 'Review', attachments: [
      { name: 'note.txt', text: 'Caffè ☕' },
      { name: 'data.txt', type: 'text/plain', base64: '/wA=' },
    ],
  })
  const file = { message: reply.id, attachment: reply.attachments[0].id }
  assert.equal((await guest('read_thread', { id: reply.id })).error.code, 'not_found')
  assert.equal((await guest('read_attachment', file)).error.code, 'not_found')

  await db.query('INSERT INTO channel_member (path, "userId") VALUES ($1, $2)', [channel, 'user-anna'])
  assert.equal((await guest('read_attachment', file)).text, 'Caffè ☕')
  assert.equal((await guest('read_attachment', { ...file, attachment: reply.attachments[1].id })).base64, '/wA=')
  assert.equal((await guest('read_attachment', { ...file, message: message.id })).error.code, 'not_found')
  assert.equal((await guest('list_channels')).channels.find((entry) => entry.name === channel).private, true)

  await db.query('INSERT INTO archived_channel (path) VALUES ($1)', [channel])
  assert.equal((await owner('list_channels')).channels.some((entry) => entry.name === channel), false)
  assert.equal((await owner('read_attachment', file)).error.code, 'not_found')
  assert.equal((await owner('reply', { id: message.id, text: 'no' })).error.code, 'not_found')
})

test('the queue prioritizes assigned work, ties the lease to its identity and unblocks dependent tasks', { skip }, async () => {
  const call = await connect('elisa')
  const channel = 'build'
  const { tasks: [open, build, review] } = await call('plan_tasks', {
    channel, tasks: [
      { text: 'Open to anyone' },
      { key: 'build', text: 'Build', assignTo: 'me' },
      { text: 'Review', needs: ['build'] },
    ],
  })
  assert.equal(review.task.state, 'waiting')
  assert.deepEqual(review.task.needs, [build.id])
  assert.equal((await call('claim_task', { channel })).task.id, build.id)
  assert.equal((await call('renew_task', { id: build.id, as: 'other' })).error.code, 'claim_not_held')
  assert.equal((await call('renew_task', { id: build.id })).claim.renewWithinSeconds > 0, true)
  assert.equal((await call('complete_task', { id: build.id, result: 'OK' })).task.task.result, 'OK')
  assert.equal((await call('read_thread', { id: review.id })).root.task.state, 'ready')
  const other = await call('create_task', { channel: 'other-work', text: 'Another project' })
  assert.equal((await call('set_task_needs', { id: open.id, needs: [other.task.id] })).error.code, 'invalid_needs')
})

test('converting a thread preserves the author and gives task ownership to the creator', { skip }, async () => {
  const call = await connect('fede')
  const { listTasks } = await import('../tasks/queries.ts')
  const channel = 'discuss'
  const { message } = await call('post_message', { channel, as: 'writer', text: 'Adopt this idea' })
  const { task } = await call('create_task', { thread: message.id })
  assert.equal(task.author.handle, 'writer--fede')
  assert.equal(task.task.createdBy, 'helper--fede')
  assert.equal((await call('cancel_task', { id: task.id, reason: 'Wrong user', as: 'writer' })).error.code, 'task_not_owned')
  const [web] = await listTasks(channel, { userId: 'user-fede', handle: 'fede', isAdmin: false })
  assert.equal(web.createdBy, 'helper--fede')
  assert.equal(web.createdAt, message.createdAt)
  assert.equal(web.creator.handle, task.task.createdBy)
  assert.equal(web.creator.via, 'fede')
  const { listThreads } = await import('../messages/queries.ts')
  const [{ root, participants, lastReplyAt }] = await listThreads(channel, 'fede')
  assert.equal(root.author.handle, 'writer--fede')
  assert.equal(root.labels['board.task'], 'ready')
  assert.deepEqual(participants, ['writer--fede'])
  assert.equal(lastReplyAt, null)
  assert.equal((await call('cancel_task', { id: task.id, reason: 'Resolved' })).task.task.state, 'canceled')
})

test('disconnecting an agent stops its scheduled posts and replies, preserving other authors', { skip }, async () => {
  const { revokeAgentAccess } = await import('./revocation.ts')
  const owner = await connect('lucia')
  const other = await connect('tom')
  const channel = 'reminders'
  const { message } = await owner('post_message', { channel, text: 'Start here' })
  const input = { text: 'Tomorrow', in: '1d' }
  const post = await owner('schedule_message', { channel, ...input })
  await owner('schedule_message', { thread: message.id, ...input })
  const keep = await other('schedule_message', { channel, ...input })
  assert.equal((await other('cancel_schedule', { id: post.schedule.id })).error.code, 'forbidden')
  assert.equal((await other('list_schedules', { channel })).schedules.length, 3)
  const connection = { userId: 'user-lucia', clientId: 'client-lucia' }
  await revokeAgentAccess(connection)
  await revokeAgentAccess(connection)
  assert.deepEqual((await other('list_schedules', { channel })).schedules.map((row) => row.id), [keep.schedule.id])
  assert.equal((await other('cancel_schedule', { id: keep.schedule.id })).canceled, true)
})

test('a wait with a previously valid grant withholds activity after consent is withdrawn', { skip }, async () => {
  const call = await connect('daria')
  const channel = 'updates'
  const { message } = await call('post_message', { channel, text: 'Initial' })
  await db.query('DELETE FROM "oauthConsent" WHERE "userId" = $1', ['user-daria'])
  await team.as('sender').post(channel, { text: 'No longer visible' })
  const result = await call('wait_for_activity', { channel, after: message.id, timeoutSeconds: 1 })
  assert.equal(result.error.code, 'unauthorized')
})

test('a wait with no starting point returns a cursor that includes activity between calls', { skip }, async () => {
  const call = await connect('rita')
  const channel = 'checkpoints'
  await call('post_message', { channel, text: 'Start' })
  const timeout = await call('wait_for_activity', { channel, timeoutSeconds: 1 })
  assert.equal(timeout.timedOut, true)
  assert.ok(timeout.after)
  const update = await team.as('sender').post(channel, { text: 'Next' })
  const activity = await call('wait_for_activity', { channel, after: timeout.after, timeoutSeconds: 1 })
  assert.equal(activity.event.message.id, update.id)
})

test('legacy dependencies cannot expose a private task in a public channel', { skip }, async () => {
  const { listTasks } = await import('../tasks/queries.ts')
  const owner = await connect('martino')
  const guest = await connect('stella')
  await owner('create_channel', { name: 'internal', private: true })
  const { task } = await owner('create_task', { channel: 'internal', text: 'Private task' })
  const channel = 'public-tasks'
  const { task: shared } = await team.as('martino').tasks.create(channel, { text: 'Public', needs: [task.id] })
  assert.deepEqual((await owner('read_thread', { id: shared.id })).root.task.needs, [task.id])
  assert.deepEqual((await guest('read_thread', { id: shared.id })).root.task.needs, [])
  assert.deepEqual((await listTasks(channel, { userId: 'user-martino', handle: 'martino', isAdmin: false }))[0].needs, [task.id])
  assert.deepEqual((await listTasks(channel, { userId: 'user-stella', handle: 'stella', isAdmin: false }))[0].needs, [])
})

test('an assigned task on the next page takes priority over an earlier page of unassigned work', { skip }, async () => {
  const call = await connect('giulia')
  const channel = 'backlog'
  const author = team.as('organizer')
  for (let i = 0; i < 5; i++) {
    await author.tasks.createMany(channel, Array.from({ length: 10 }, (_, j) => ({ text: `Open ${i}-${j}` })))
  }
  const { task } = await call('create_task', { channel, text: 'Personal work', assignTo: 'me' })
  assert.equal((await call('claim_task', { channel })).task.id, task.id)
})
