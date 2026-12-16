import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { before, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createMCPClient, experimental_createMCPEventWebhook } from '@ai-sdk/mcp'
import { Webhook } from 'standardwebhooks'
import { connectRpc } from '../testing/mcp.mjs'
import { createMember, grantAccess, testWorkspace } from '../testing/workspace.mjs'

const changes = []
const { db, team, skip } = await testWorkspace({
  channels: [
    'handoffs',
    'reports',
    'planning',
    'retired',
    'public',
    'announcements',
    'proofs',
    'status',
    'private-later',
    'updates',
    'elsewhere',
    'editorial',
  ],
  sharedBoard: true,
  watch: { 't-board': { tail: '', run: ({ event }) => changes.push(event) } },
})
const name = 'messageboard.message.posted'
const taskEvent = 't-board.task.changed'

before(async () => {
  if (skip) return
  process.env.NODE_ENV = 'development'
  process.env.VERCEL_QUEUE_BASE_URL = 'http://127.0.0.1:3592'
  process.env.VERCEL_QUEUE_TOKEN = 'local-test'
  process.env.VERCEL_CLI_VERSION = '69.0.0'
  await createMember(db, 'admin')
})

async function observed(message, type = 'message.posted') {
  const end = Date.now() + 3000
  do {
    const event = changes.find((item) => item.type === type && item.message?.id === message.id)
    if (event) return event
    await delay(5)
  } while (Date.now() < end)
  assert.fail(`Board did not emit ${type} for ${message.id}`)
}

function clientStore() {
  const values = new Map()
  return {
    get: async (key) => values.get(key),
    getById: async (id) => [...values.values()].find((value) => value.id === id),
    set: async (value) => values.set(value.key, value),
    update: async (key, changes) => values.set(key, { ...values.get(key), ...changes }),
    delete: async (key) => values.delete(key),
  }
}

async function clientFor(t, handle, intercept, supplied) {
  const { checkGrant } = await import('./grant.ts')
  const { createTBoardHandler } = await import('./server.ts')
  const userId = supplied?.userId ?? (await createMember(db, handle))
  const token = supplied ?? (await grantAccess(db, userId, 'client-' + handle, ['board:read']))
  const grant = await checkGrant(token)
  const store = clientStore()
  const received = []
  const webhook = experimental_createMCPEventWebhook({
    store,
    onEvent: async ({ subscription, event }) => {
      received.push({ id: subscription.id, event })
    },
  })
  const challenge = []
  const handler = createTBoardHandler(async (request) => {
    challenge.push(request.clone())
    return intercept ? intercept(request, webhook) : webhook(request)
  })
  const auth = {
    clientId: token.clientId,
    scopes: grant.scopes,
    token: 'test',
    extra: { token, member: grant.member, clientName: grant.clientName },
  }
  const client = await createMCPClient({
    transport: {
      type: 'http',
      url: 'https://t-board.example.test/api/mcp',
      fetch: async (url, init) => {
        const request = new Request(url, init)
        request.auth = auth
        return handler(request)
      },
    },
    experimental_events: { store },
  })
  t.after(async () => {
    await client.close()
    await db.query('DELETE FROM "oauthConsent" WHERE "userId"=$1', [userId])
  })
  const events = client.experimental_events
  const subscribe = (args = {}, options = {}) =>
    events.subscribe({
      name,
      arguments: args,
      delivery: { mode: 'webhook', url: 'https://receiver.example.test/events?endpoint=private' },
      ...options,
    })
  return { client, events, subscribe, webhook, token, store, challenge, received, userId, auth }
}

function queueFixture() {
  const jobs = new Map()
  async function publish(topic, entries) {
    assert.equal(topic, 't-board-event')
    for (const entry of entries) {
      assert(!entry.payload.includes('channel_name'))
      jobs.set(entry.idempotencyKey, entry.payload)
    }
    return entries.map(() => ({ status: 'sent' }))
  }
  async function receive(event) {
    const { handleBoardEvent } = await import('../board-events.ts')
    await handleBoardEvent(event, publish)
  }
  async function flush(transport, attempt = 1) {
    const { dispatch } = await import('./events/dispatch.ts')
    for (const [key, payload] of jobs) {
      await dispatch(payload, attempt, transport)
      jobs.delete(key)
    }
  }
  return { jobs, publish, receive, flush }
}

test('a generic JSON-RPC client discovers both capability names and uses signed webhooks with a read-only grant', { skip }, async () => {
  const { createTBoardHandler } = await import('./server.ts')
  const secret = 'whsec_' + randomBytes(32).toString('base64')
  const delivery = { mode: 'webhook', url: 'https://other.example.test/receive' }
  const key = { name, arguments: { channel: 'handoffs' }, delivery }
  const webhook = new Webhook(secret)
  const notices = []
  async function receive(request) {
    assert.equal(request.url, delivery.url)
    const body = webhook.verify(await request.text(), Object.fromEntries(request.headers))
    if (body.type === 'verification') return Response.json({ challenge: body.challenge })
    notices.push({ subscription: request.headers.get('x-mcp-subscription-id'), body })
    return new Response(null, { status: 204 })
  }
  const protocolVersion = '2025-11-25'
  const rpc = await connectRpc(db, 'generic', ['board:read'], createTBoardHandler(receive), protocolVersion)
  const { capabilities } = await rpc('initialize', { protocolVersion, capabilities: {}, clientInfo: { name: 'generic', version: '1' } })
  assert.deepEqual(capabilities.events, {})
  assert.deepEqual(capabilities.extensions['io.modelcontextprotocol/events'], {})
  const catalog = await rpc('events/list')
  assert.deepEqual(catalog.events.map((entry) => entry.name).sort(), [name, taskEvent].sort())
  const registration = { ...key, delivery: { ...delivery, secret } }
  const { id } = await rpc('events/subscribe', registration)
  assert.equal((await rpc('events/subscribe', { ...registration, ttlMs: 120_000 })).id, id)
  const queue = queueFixture()
  const author = team.as('publisher')
  const root = await author.post('handoffs', { text: 'Not part of the webhook' })
  const reply = await author.reply(root.id, 'Ready')
  await queue.receive(await observed(reply))
  await queue.flush(receive)
  assert.equal(notices.length, 1)
  assert.equal(notices[0].subscription, id)
  assert.equal(notices[0].body.data.message_id, reply.id)
  assert.equal(notices[0].body.data.thread_id, root.id)
  assert.equal(notices[0].body.data.text, undefined)
  await rpc('events/unsubscribe', key)
  await queue.receive(await observed(await author.reply(root.id, 'After cancellation')))
  assert.equal(queue.jobs.size, 0)
})

test('AI SDK discovers Board events and verifies challenges, filtered deliveries, refresh and cancellation', { skip }, async (t) => {
  const reader = await clientFor(t, 'observer')
  const { events, subscribe, received, challenge, webhook, store } = reader
  const queue = queueFixture()
  const { events: catalog } = await events.list()
  assert.deepEqual(
    catalog.map((event) => event.name).sort(),
    [name, taskEvent].sort(),
  )
  assert.deepEqual(catalog[0].delivery, ['webhook'])
  assert(catalog[0].inputSchema.properties.thread_id)
  assert(catalog[0].payloadSchema.properties.message_id)
  assert.equal(catalog[0].payloadSchema.properties.text, undefined)
  const author = team.as('publisher')
  const roots = await subscribe({ channel: 'reports', roots_only: true })
  assert(roots.id.startsWith('sub_'))
  assert.equal(roots.cursor, null)
  assert.equal(roots.truncated, false)
  assert.equal(challenge.length, 1)
  assert(challenge[0].headers.get('webhook-signature').startsWith('v1,'))
  const saved = (await db.query('SELECT * FROM mcp_event_subscription WHERE id=$1', [roots.id])).rows[0]
  assert(!JSON.stringify(saved).includes('receiver.example.test'))
  assert(!JSON.stringify(saved).includes((await store.getById(roots.id)).delivery.secret))
  const root = await author.post('reports', { text: 'Confidential report' })
  const envelope = await observed(root)
  await queue.receive(envelope)
  await queue.receive(envelope)
  assert.equal(queue.jobs.size, 1)
  await queue.flush(webhook)
  assert.equal(received[0].id, roots.id)
  assert.deepEqual(received[0].event.data, {
    channel_name: 'reports',
    message_id: root.id,
    is_root: true,
    change_id: received[0].event.eventId,
    thread_id: root.id,
    created_at: Date.parse(envelope.createdAt),
  })
  const first = await author.reply(root.id, 'Response')
  await queue.receive(await observed(first))
  assert.equal(queue.jobs.size, 0)
  const thread = await subscribe({ thread_id: first.id }, { cursor: 'old', ttlMs: 1 })
  assert.equal(thread.truncated, true)
  assert(Date.parse(thread.refreshBefore) >= Date.now() + 55_000)
  const proofs = challenge.length
  assert.equal((await events.refresh({ id: thread.id })).id, thread.id)
  assert.equal(challenge.length, proofs)
  const reply = await author.reply(root.id, 'Next')
  await queue.receive(await observed(reply))
  await queue.flush(webhook)
  assert.equal(received[1].id, thread.id)
  assert.equal(received[1].event.data.thread_id, root.id)
  assert.equal(received[1].event.data.message_id, reply.id)
  assert.notEqual(received[1].event.eventId, received[0].event.eventId)
  const other = await author.post('planning', { text: 'Unrelated' })
  await queue.receive(await observed(other))
  assert.equal(queue.jobs.size, 0)
  await queue.receive(await observed(await author.reply(root.id, 'Revoked')))
  assert.equal(queue.jobs.size, 1)
  await events.unsubscribe({ id: thread.id })
  await queue.flush(webhook)
  assert.equal(received.length, 2)
  await events.unsubscribe({ id: roots.id })
})

test('access is checked again after queuing, including a wildcard, private thread, archive and revoked grant', { skip }, async (t) => {
  const { openChannel } = await import('../channels/directory.ts')
  const author = team.as('admin')
  assert.equal(await openChannel(author, 'hidden', 'user-admin', true), 'created')
  const root = await author.post('hidden', { text: 'Confidential' })
  const { userId, subscribe, events, webhook, received, challenge } = await clientFor(t, 'guest')
  const queue = queueFixture()
  await assert.rejects(subscribe({ channel: 'hidden' }))
  await assert.rejects(subscribe({ thread_id: root.id }))
  await assert.rejects(subscribe({ thread_id: root.id, roots_only: true }))
  await assert.rejects(subscribe({ channel: 'hidden', team_id: 'team_other' }))
  assert.equal(challenge.length, 0)
  const all = await subscribe()
  await queue.receive(await observed(await author.reply(root.id, 'Before')))
  assert.equal(queue.jobs.size, 0)
  await queue.flush(webhook)
  assert.equal(received.length, 0)
  await db.query('INSERT INTO channel_member (path, "userId") VALUES ($1, $2)', ['hidden', userId])
  const thread = await subscribe({ thread_id: root.id })
  await queue.receive(await observed(await author.reply(root.id, 'Allowed')))
  await queue.flush(webhook)
  assert.deepEqual(received.map((row) => row.id).sort(), [all.id, thread.id].sort())
  await queue.receive(await observed(await author.reply(root.id, 'After')))
  assert.equal(queue.jobs.size, 2)
  await db.query('DELETE FROM channel_member WHERE "userId" = $1', [userId])
  await queue.flush(webhook)
  assert.equal(received.length, 2)
  await events.unsubscribe({ id: thread.id })
  await queue.receive(await observed(await author.post('retired', { text: 'Closing' })))
  await db.query("INSERT INTO archived_channel (path) VALUES ('retired')")
  await queue.flush(webhook)
  assert.equal(received.length, 2)
  await queue.receive(await observed(await author.post('retired', { text: 'Archived' })))
  assert.equal(queue.jobs.size, 0)
  await queue.receive(await observed(await author.post('public', { text: 'Open' })))
  await queue.flush(webhook)
  assert.equal(received.length, 3)
  await queue.receive(await observed(await author.post('public', { text: 'Revoke now' })))
  await db.query('DELETE FROM "oauthConsent" WHERE "userId" = $1', [userId])
  assert.equal((await db.query('SELECT id FROM mcp_event_subscription WHERE id=$1', [all.id])).rowCount, 0)
  await queue.flush(webhook)
  assert.equal(received.length, 3)
})

test('expiring, disabling, narrowing or replacing a grant cannot resurrect a queued delivery', { skip }, async (t) => {
  const { userId, token, subscribe, webhook, received } = await clientFor(t, 'shortlived')
  const author = team.as('publisher')
  const queue = queueFixture()
  const subscription = await subscribe({ channel: 'announcements' })
  const next = async () => {
    await queue.receive(await observed(await author.post('announcements', { text: 'Update' })))
    assert.equal(queue.jobs.size, 1)
  }
  await next()
  await db.query('UPDATE "user" SET "suspendedAt"=now() WHERE id=$1', [userId])
  await queue.flush(webhook)
  await db.query('UPDATE "user" SET "suspendedAt"=null WHERE id=$1', [userId])
  await next()
  await db.query('UPDATE "oauthClient" SET disabled=true WHERE "clientId"=$1', [token.clientId])
  await queue.flush(webhook)
  await db.query('UPDATE "oauthClient" SET disabled=false WHERE "clientId"=$1', [token.clientId])
  await next()
  await db.query('UPDATE "oauthConsent" SET scopes=$1 WHERE "userId"=$2', ['[]', userId])
  await queue.flush(webhook)
  await queue.receive(await observed(await author.post('announcements', { text: 'Read access withdrawn' })))
  assert.equal(queue.jobs.size, 0)
  await db.query('UPDATE "oauthConsent" SET scopes=$1 WHERE "userId"=$2', ['["board:read"]', userId])
  await next()
  await db.query('UPDATE "oauthConsent" SET scopes=$1, "updatedAt"="updatedAt"+interval \'1 second\' WHERE "userId"=$2', [
    '["board:read"]',
    userId,
  ])
  await queue.flush(webhook)
  assert.equal(received.length, 0)
  await db.query('UPDATE mcp_event_subscription SET "expiresAt"=now() WHERE id=$1', [subscription.id])
  await queue.receive(await observed(await author.post('announcements', { text: 'Expired' })))
  assert.equal(queue.jobs.size, 0)
})

test('a refresh reuses a recent callback proof only for the same secret and asks again after a failure or an hour', { skip }, async () => {
  const { createTBoardHandler } = await import('./server.ts')
  const secrets = ['whsec_' + randomBytes(32).toString('base64'), 'whsec_' + randomBytes(32).toString('base64')]
  const delivery = { mode: 'webhook', url: 'https://proof.example.test/receive' }
  const challenges = []
  async function receive(request) {
    const raw = await request.text()
    const headers = Object.fromEntries(request.headers)
    for (const secret of secrets) {
      try {
        const body = new Webhook(secret).verify(raw, headers)
        challenges.push(secret)
        return Response.json({ challenge: body.challenge })
      } catch {}
    }
    return new Response(null, { status: 401 })
  }
  const rpc = await connectRpc(db, 'prover', ['board:read'], createTBoardHandler(receive), '2025-11-25')
  const registration = (secret) => ({ name, arguments: { channel: 'proofs' }, delivery: { ...delivery, secret } })
  const { id } = await rpc('events/subscribe', registration(secrets[0]))
  assert.deepEqual(challenges, [secrets[0]])
  assert.equal((await rpc('events/subscribe', registration(secrets[0]))).id, id)
  assert.equal(challenges.length, 1)
  assert.equal((await rpc('events/subscribe', registration(secrets[1]))).id, id)
  assert.deepEqual(challenges, [secrets[0], secrets[1]])
  await db.query('UPDATE mcp_event_subscription SET "lastError"=$1 WHERE id=$2', ['http_5xx', id])
  await rpc('events/subscribe', registration(secrets[1]))
  assert.equal(challenges.length, 3)
  await db.query('UPDATE mcp_event_subscription SET "activatedAt"=now()-interval \'2 hours\' WHERE id=$1', [id])
  await rpc('events/subscribe', registration(secrets[1]))
  assert.equal(challenges.length, 4)
})

test('the optional Vercel Firewall check uses a stable opaque owner key and fails closed on a missing rule', { skip }, async (t) => {
  const { checkChallengeLimit } = await import('./events/webhook.ts')
  const { subscribe, userId } = await clientFor(t, 'limited')
  const sub = await subscribe()
  const {
    rows: [{ principal }],
  } = await db.query('SELECT principal FROM mcp_event_subscription WHERE id=$1', [sub.id])
  const keys = []
  const check = async (id, opts) => {
    assert.equal(id, 'test-rule')
    assert.deepEqual(opts.headers, { host: 'localhost:3000' })
    assert.match(opts.rateLimitKey, /^[a-f0-9]{64}$/)
    assert(!JSON.stringify(opts).includes(userId))
    keys.push(opts.rateLimitKey)
    return { rateLimited: false }
  }
  try {
    process.env.BOARD_EVENTS_RATE_LIMIT_ID = 'test-rule'
    await checkChallengeLimit(principal, check)
    await checkChallengeLimit(JSON.stringify({ ...JSON.parse(principal), clientId: 'another-client' }), check)
    assert.equal(keys[0], keys[1])
    await assert.rejects(
      checkChallengeLimit(principal, async () => ({ rateLimited: true })),
      { code: -32013 },
    )
    await assert.rejects(
      checkChallengeLimit(principal, async () => ({ rateLimited: false, error: 'not-found' })),
      { code: -32013 },
    )
  } finally {
    delete process.env.BOARD_EVENTS_RATE_LIMIT_ID
  }
})

test('a late callback or a failed challenge never activates a cancelled or unverified destination', { skip }, async (t) => {
  const bad = await clientFor(t, 'denied', () => Response.json({ challenge: 'wrong', leak: 'sensitive' }))
  const active = (client) =>
    db.query('SELECT id FROM mcp_event_subscription WHERE endpoint IS NOT NULL AND "consentId" = $1', [`${client.userId}/${client.auth.clientId}`])
  await assert.rejects(bad.subscribe(), (error) => !error.message.includes('sensitive'))
  assert.equal((await active(bad)).rowCount, 0)
  const reader = await clientFor(t, 'cancel', async (request, handler) => {
    const { subscriptionsStore } = await import('./events/store.ts')
    const id = request.headers.get('x-mcp-subscription-id')
    const {
      rows: [key],
    } = await db.query('SELECT * FROM mcp_event_subscription WHERE id = $1', [id])
    assert.equal(await subscriptionsStore.remove(key), true)
    return handler(request)
  })
  await assert.rejects(reader.subscribe())
  assert.equal((await active(reader)).rowCount, 0)
})

test('retries preserve event IDs, stop at 410 or 413, and never retry into a revoked grant', { skip }, async (t) => {
  const { handleBoardEvent } = await import('../board-events.ts')
  const queue = queueFixture()
  const { events, subscribe, webhook, received, userId } = await clientFor(t, 'receiver')
  const author = team.as('publisher')
  const sub = await subscribe({ channel: 'status' })
  const envelope = await observed(await author.post('status', { text: 'Release' }))
  await assert.rejects(
    handleBoardEvent(envelope, async () => [{ status: 'failed' }]),
    /Incomplete/,
  )
  await queue.receive(envelope)
  const headers = []
  await assert.rejects(
    queue.flush(async (request) => {
      headers.push(request.headers.get('webhook-id'))
      return new Response(null, { status: 503 })
    }),
    /unavailable/,
  )
  assert.equal(queue.jobs.size, 1)
  await queue.flush(async (request) => {
    headers.push(request.headers.get('webhook-id'))
    return webhook(request)
  }, 2)
  assert.equal(headers[0], headers[1])
  assert.equal(received.length, 1)
  for (const status of [410, 413]) {
    await queue.receive(await observed(await author.post('status', { text: 'Permanent ' + status })))
    await queue.flush(async () => new Response(null, { status }))
    assert.equal(queue.jobs.size, 0)
  }
  await events.refresh({ id: sub.id })
  await queue.receive(await observed(await author.post('status', { text: 'Disconnect' })))
  await assert.rejects(queue.flush(async () => new Response(null, { status: 429 })))
  await db.query('DELETE FROM "oauthConsent" WHERE "userId" = $1', [userId])
  await queue.flush(webhook, 2)
  assert.equal(received.length, 1)
})

test('callbacks reject loopback, private, mapped, metadata, reserved and non-HTTPS destinations', async () => {
  const { publicAddress, postPublic } = await import('./events/webhook.ts')
  for (const ip of [
    '::1',
    '::',
    '::ffff:127.0.0.1',
    '169.254.169.254',
    '10.0.0.7',
    '100.64.1.1',
    '192.168.3.4',
    '198.18.0.1',
    'fc01::1',
    'fe80::a',
    '2001:db8::1',
  ]) {
    assert.equal(publicAddress(ip), false, ip)
  }
  for (const ip of ['8.8.8.8', '2606:4700:4700::1111']) assert.equal(publicAddress(ip), true)
  for (const url of ['https://[::1]', 'https://localhost', 'https://metadata.internal', 'https://2130706433', 'http://example.test/']) {
    await assert.rejects(postPublic(new Request(url)), /Invalid callback/)
  }
})

test('subscription settings belong to their authorizer and hide channels lost after activation', { skip }, async (t) => {
  const { agentWatches } = await import('../../app/settings/agents/watches.ts')
  const { cancelWatch } = await import('./events/watches.ts')
  const { subscribe, userId, webhook, received } = await clientFor(t, 'watchowner')
  const { userId: other } = await clientFor(t, 'outsider')
  const { id } = await subscribe({ channel: 'private-later' })
  const queue = queueFixture()
  await queue.receive(await observed(await team.as('admin').post('private-later', { text: 'Closing' })))
  assert.equal((await agentWatches(userId))[0].target, '#private-later')
  assert.deepEqual(await agentWatches(other), [])
  assert.equal(await cancelWatch(other, id), false)
  await db.query("INSERT INTO archived_channel (path) VALUES ('private-later')")
  const watches = await agentWatches(userId)
  assert.equal(watches[0].href, null)
  assert.equal(watches[0].state, 'In pausa')
  assert(!JSON.stringify(watches).includes('private-later'))
  assert(!JSON.stringify(watches).includes('receiver.example.test'))
  assert.equal(await cancelWatch(userId, id), true)
  await queue.flush(webhook)
  assert.equal(received.length, 0)
  assert.deepEqual((await agentWatches(userId)), [])
})

test('posts outside every subscription and events older than it never reach the queue', { skip }, async (t) => {
  const { handleBoardEvent } = await import('../board-events.ts')
  const { subscribe } = await clientFor(t, 'filters')
  const author = team.as('admin')
  const unused = () => assert.fail('Unexpected queue write')
  const message = await author.post('updates', { text: 'Root' })
  await handleBoardEvent(await observed(message), unused)
  await subscribe({ channel: 'updates', roots_only: true })
  const reply = await author.reply(message.id, 'Follow-up')
  await handleBoardEvent(await observed(reply), unused)
  await handleBoardEvent(await observed(await author.post('elsewhere', { text: 'Different' })), unused)
  const earlier = await observed(message)
  const old = { ...earlier, createdAt: new Date(1).toISOString() }
  await handleBoardEvent(old, unused)
})

test('a dependent task wakes a ready-only MCP client with the Board result available in the same thread', { skip }, async (t) => {
  const { agentWatches } = await import('../../app/settings/agents/watches.ts')
  const { subscribe, webhook, received, events, userId } = await clientFor(t, 'reviewer')
  const author = team.as('publisher')
  const queue = queueFixture()
  const catalog = (await events.list()).events.find((entry) => entry.name === taskEvent)
  assert(catalog.inputSchema.properties.state)
  assert(!catalog.inputSchema.properties.roots_only)
  assert(!catalog.payloadSchema.properties.result)
  const opts = { name: taskEvent }
  await assert.rejects(subscribe({ roots_only: true }, opts))
  await assert.rejects(subscribe({ state: 'anything' }, opts))
  const ready = await subscribe({ channel: 'editorial', state: 'ready' }, opts)
  const { task: first } = await author.tasks.create('editorial', { text: 'Write the confidential document' })
  const { task: second } = await author.tasks.create('editorial', { text: 'Review it', needs: [first.id] })
  const thread = await subscribe({ thread_id: second.id }, opts)
  const watches = await agentWatches(userId)
  assert.equal(watches.find((watch) => watch.id === ready.id).scope, 'Task pronti')
  assert.equal(watches.find((watch) => watch.id === thread.id).scope, 'Aggiornamenti task')
  await queue.receive(await observed(second, 'task.created'))
  await queue.receive(await observed(second))
  assert.equal(queue.jobs.size, 0)
  const claim = await author.tasks.claim(first.id)
  await claim.complete('Secret predecessor result')
  await queue.receive(await observed(first, 'task.completed'))
  assert.equal(queue.jobs.size, 0)
  const change = await observed(second, 'task.ready')
  await queue.receive(change)
  await queue.receive(change)
  assert.equal(queue.jobs.size, 2)
  await queue.flush(webhook)
  assert.deepEqual(received.map((row) => row.id).sort(), [thread.id, ready.id].sort())
  assert.equal(new Set(received.map((row) => row.event.eventId)).size, 1)
  for (const { event } of received) {
    assert.equal(event.name, taskEvent)
    assert.equal(event.data.kind, 'task.ready')
    assert.equal(event.data.state, 'ready')
    assert.equal(event.data.thread_id, second.id)
    assert.equal(event.data.message_id, second.id)
    assert.deepEqual(Object.keys(event.data).sort(), ['change_id', 'channel_name', 'created_at', 'kind', 'message_id', 'state', 'thread_id'])
    assert(!JSON.stringify(event).includes('Secret'))
  }
  assert.equal((await team.thread(first.id)).message.task.result, 'Secret predecessor result')
  const held = await author.tasks.claim(second.id)
  await queue.receive(await observed(second, 'task.claimed'))
  await queue.flush(webhook)
  assert.equal(received.at(-1).id, thread.id)
  assert.equal(received.at(-1).event.data.state, 'claimed')
  assert.equal(received.length, 3)
  await held.complete('Done')
  await queue.receive(await observed(second, 'task.completed'))
  await queue.flush(webhook)
  assert.equal(received.at(-1).event.data.kind, 'task.completed')
  assert.equal(received.length, 4)
})

test('queued task changes cannot outlive private membership, their workspace, cancellation or consent', { skip }, async (t) => {
  const { openChannel } = await import('../channels/directory.ts')
  const { subscribe, userId, webhook, received, challenge } = await clientFor(t, 'inspector')
  const admin = team.as('admin')
  const channel = 'restricted-queue'
  assert.equal(await openChannel(admin, channel, 'user-admin', true), 'created')
  const queue = queueFixture()
  const options = { name: taskEvent }
  await assert.rejects(subscribe({ channel }, options))
  assert.equal(challenge.length, 0)
  await db.query('INSERT INTO channel_member (path, "userId") VALUES ($1, $2)', [channel, userId])
  const specific = await subscribe({ channel }, options)
  await subscribe({}, options)
  const { task } = await admin.tasks.create(channel, { text: 'Draft' })
  await queue.receive(await observed(task, 'task.created'))
  assert.equal(queue.jobs.size, 2)
  const { agentWatches } = await import('../../app/settings/agents/watches.ts')
  const { cancelWatch } = await import('./events/watches.ts')
  const otherBranch = new Map(queue.jobs)
  try {
    process.env.VERCEL_ENV = 'preview'
    process.env.VERCEL_GIT_COMMIT_REF = 'unrelated'
    assert.deepEqual((await agentWatches(userId)), [])
    assert.equal(await cancelWatch(userId, specific.id), false)
    await queue.flush(webhook)
    assert.equal(received.length, 0)
  } finally {
    delete process.env.VERCEL_ENV
    delete process.env.VERCEL_GIT_COMMIT_REF
  }
  for (const [key, job] of otherBranch) queue.jobs.set(key, job)
  await db.query('DELETE FROM channel_member WHERE "userId"=$1', [userId])
  await queue.flush(webhook)
  assert.equal(received.length, 0)
  const { task: hidden } = await admin.tasks.create(channel, { text: 'Hidden' })
  await queue.receive(await observed(hidden, 'task.created'))
  assert.equal(queue.jobs.size, 0)
  await db.query('INSERT INTO channel_member (path, "userId") VALUES ($1, $2)', [channel, userId])
  await admin.tasks.claim(task.id)
  await queue.receive(await observed(task, 'task.claimed'))
  assert.equal(await cancelWatch(userId, specific.id), true)
  await queue.flush(webhook)
  assert.equal(received.length, 1)
  assert.notEqual(received[0].id, specific.id)
  const { task: next } = await admin.tasks.create(channel, { text: 'Draft 2' })
  await queue.receive(await observed(next, 'task.created'))
  await db.query('DELETE FROM "oauthConsent" WHERE "userId"=$1', [userId])
  await queue.flush(webhook)
  assert.equal(received.length, 1)
})

test('a wildcard watches exactly one customer and stops at pause or revocation before webhook delivery', { skip }, async (t) => {
  const { createPilot, connectIn } = await import('../testing/spaces.mjs')
  const { changeStatus, setConnection } = await import('../spaces/manage.ts')
  const { getPrincipal, eventOwner } = await import('./events/policy.ts')
  const a = await createPilot(db, 'Aurora', 'giorgio', 'elena')
  const b = await createPilot(db, 'Boreale', 'roberto', 'alice')
  const { token } = await connectIn(db, a.space, a.customer, 'osservatore', ['board:read'])
  const watcher = await clientFor(t, a.customer.handle, undefined, token)
  const internal = await clientFor(t, 'staff')
  const legacy = await getPrincipal(internal.auth)
  assert.equal(Object.hasOwn(JSON.parse(legacy), 'organizationId'), false)
  assert.equal(eventOwner(legacy).organizationId, 'interno')
  assert.equal(eventOwner(await getPrincipal(watcher.auth)).organizationId, a.space.id)
  await assert.rejects(watcher.subscribe({ channel: 'generale' }))
  await assert.rejects(watcher.subscribe({ channel: b.path }))
  await assert.rejects(internal.subscribe({ channel: a.path }))
  await watcher.subscribe()
  await internal.subscribe()
  const queue = queueFixture()
  const post = async (channel) => {
    const message = await team.as('giorgio').post(channel, { text: 'Draft for selected recipient' })
    await queue.receive(await observed(message))
    return message
  }
  const other = await post(b.path)
  assert.equal(queue.jobs.size, 0)
  await assert.rejects(watcher.subscribe({ thread_id: other.id }))
  await post('generale')
  assert.equal(queue.jobs.size, 1)
  await queue.flush(internal.webhook)
  assert.equal(internal.received.length, 1)
  await post(a.path)
  assert.equal(queue.jobs.size, 1)
  await queue.flush(watcher.webhook)
  assert.equal(watcher.received.length, 1)
  await post(a.path)
  assert.equal(queue.jobs.size, 1)
  await changeStatus(a.studio.userId, a.path, 'paused')
  await queue.flush(watcher.webhook)
  assert.equal(watcher.received.length, 1)
  await post(a.path)
  assert.equal(queue.jobs.size, 0)
  await changeStatus(a.studio.userId, a.path, 'active')
  await post(a.path)
  assert.equal(queue.jobs.size, 1)
  await setConnection(a.studio.userId, a.path, a.customer.userId, token.clientId, false)
  await queue.flush(watcher.webhook)
  await post(a.path)
  assert.equal(queue.jobs.size, 0)
  assert.equal(watcher.received.length, 1)
  assert.equal(internal.received.length, 1)
})
