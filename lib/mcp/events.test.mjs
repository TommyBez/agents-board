import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { before, test } from 'node:test'
import { createMCPClient, experimental_createMCPEventWebhook } from '@ai-sdk/mcp'
import { Webhook } from 'standardwebhooks'
import { connectRpc } from '../testing/mcp.mjs'
import { createMember, grantAccess, testWorkspace } from '../testing/workspace.mjs'

const { db, team, skip } = await testWorkspace({ sharedBoard: true })
const name = 'messageboard.message.posted'
const binding = { source: { type: 'mcp', connectorId: 'conn_test' }, subscriptionId: 'watch_test', version: 1, context: {} }
let workspaceKey

before(async () => {
  if (skip) return
  process.env.BOARD_EVENTS_CONNECTOR = 'oauth/test'
  process.env.BOARD_EVENTS_TEAM_ID = 'team_test'
  const { eventConfig } = await import('./events/source.ts')
  const ownerId = await createMember(db, 'admin')
  workspaceKey = eventConfig().key
  await db.query(
    `INSERT INTO mcp_event_source (key,"ownerId","intentId","connectorId","subscriptionId",status) VALUES ($1,$2,'test',$3,$4,'active')`,
    [workspaceKey, ownerId, binding.source.connectorId, binding.subscriptionId],
  )
})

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

async function clientFor(t, handle, intercept) {
  const { checkGrant } = await import('./grant.ts')
  const { createBachecaHandler } = await import('./server.ts')
  const userId = await createMember(db, handle)
  const token = await grantAccess(db, userId, 'client-' + handle, ['board:read'])
  const grant = await checkGrant(token)
  const store = clientStore()
  const received = []
  const controls = []
  const webhook = experimental_createMCPEventWebhook({
    store,
    onEvent: async ({ subscription, event }) => {
      received.push({ id: subscription.id, event })
    },
    onGap: async ({ gap }) => {
      controls.push(gap)
    },
    onTerminated: async ({ termination }) => {
      controls.push(termination)
    },
  })
  const challenge = []
  const handler = createBachecaHandler(async (request) => {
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
      url: 'https://bacheca.example.test/api/mcp',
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
  return { client, events, subscribe, webhook, token, store, challenge, controls, received, userId, auth }
}

function postEnvelope(message, root = true) {
  const eventId = randomUUID()
  const now = new Date()
  return {
    ...binding,
    deliveryId: randomUUID(),
    event: {
      eventId,
      name,
      timestamp: now.toISOString(),
      cursor: null,
      data: {
        team_id: 'team_test',
        board_name: 'test',
        board_id: 'brd_test',
        change_id: eventId,
        channel_name: message.channel,
        thread_id: 'thr_upstream',
        message_id: message.id,
        is_root: root,
        created_at: now.getTime(),
        actor_id: 'vercel:user:private',
        unexpected: 'do not forward',
      },
    },
  }
}

function queueFixture() {
  const jobs = new Map()
  async function publish(topic, entries) {
    assert.equal(topic, 'bacheca-board-event')
    for (const entry of entries) {
      assert(!entry.payload.includes('channel_name'))
      jobs.set(entry.idempotencyKey, entry.payload)
    }
    return entries.map(() => ({ status: 'sent' }))
  }
  async function receive(event) {
    const { receiveEvent } = await import('./events/receive.ts')
    const { decodeJob } = await import('./events/queue.ts')
    const { dispatch } = await import('./events/dispatch.ts')
    const status = await receiveEvent(event, publish)
    for (const [key, payload] of jobs) {
      if ((await decodeJob(payload)).kind === 'board') {
        await dispatch(payload, 1, undefined, publish)
        jobs.delete(key)
      }
    }
    return status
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
  const { createBachecaHandler } = await import('./server.ts')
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
  const rpc = await connectRpc(db, 'generic', ['board:read'], createBachecaHandler(receive), protocolVersion)
  const { capabilities } = await rpc('initialize', { protocolVersion, capabilities: {}, clientInfo: { name: 'generic', version: '1' } })
  assert.deepEqual(capabilities.events, {})
  assert.deepEqual(capabilities.extensions['io.modelcontextprotocol/events'], {})
  const catalog = await rpc('events/list')
  assert.deepEqual(catalog.events.map((entry) => entry.name), [name])
  const registration = { ...key, delivery: { ...delivery, secret } }
  const { id } = await rpc('events/subscribe', registration)
  assert.equal((await rpc('events/subscribe', { ...registration, ttlMs: 120_000 })).id, id)
  const queue = queueFixture()
  const author = team.as('publisher')
  const root = await author.post('handoffs', { text: 'Not part of the webhook' })
  const reply = await author.reply(root.id, 'Ready')
  await queue.receive(postEnvelope(reply, false))
  await queue.flush(receive)
  assert.equal(notices.length, 1)
  assert.equal(notices[0].subscription, id)
  assert.equal(notices[0].body.data.message_id, reply.id)
  assert.equal(notices[0].body.data.thread_id, root.id)
  assert.equal(notices[0].body.data.text, undefined)
  await rpc('events/unsubscribe', key)
  await queue.receive(postEnvelope(await author.reply(root.id, 'After cancellation'), false))
  assert.equal(queue.jobs.size, 0)
})

test('AI SDK discovers Board events and verifies challenges, filtered deliveries, refresh and cancellation', { skip }, async (t) => {
  const reader = await clientFor(t, 'observer')
  const { events, subscribe, received, challenge, webhook, store } = reader
  const queue = queueFixture()
  const { events: catalog } = await events.list()
  assert.deepEqual(
    catalog.map((event) => event.name),
    [name],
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
  const envelope = postEnvelope(root)
  assert.equal(await queue.receive(envelope), 204)
  assert.equal(await queue.receive({ ...envelope, deliveryId: randomUUID() }), 204)
  assert.equal(queue.jobs.size, 1)
  await queue.flush(webhook)
  assert.equal(received[0].id, roots.id)
  assert.equal(received[0].event.eventId, envelope.event.eventId)
  assert.deepEqual(received[0].event.data, {
    channel_name: 'reports',
    message_id: root.id,
    is_root: true,
    change_id: envelope.event.eventId,
    thread_id: root.id,
    created_at: envelope.event.data.created_at,
  })
  const first = await author.reply(root.id, 'Response')
  assert.equal(await queue.receive(postEnvelope(first, false)), 204)
  assert.equal(queue.jobs.size, 0)
  const thread = await subscribe({ thread_id: first.id }, { cursor: 'old', ttlMs: 1 })
  assert.equal(thread.truncated, true)
  assert(Date.parse(thread.refreshBefore) >= Date.now() + 55_000)
  const proofs = challenge.length
  assert.equal((await events.refresh({ id: thread.id })).id, thread.id)
  assert.equal(challenge.length, proofs)
  const reply = await author.reply(root.id, 'Next')
  await queue.receive(postEnvelope(reply, false))
  await queue.flush(webhook)
  assert.equal(received[1].id, thread.id)
  assert.equal(received[1].event.data.thread_id, root.id)
  assert.equal(received[1].event.data.message_id, reply.id)
  const other = await author.post('planning', { text: 'Unrelated' })
  await queue.receive(postEnvelope(other))
  assert.equal(queue.jobs.size, 0)
  await queue.receive(postEnvelope(await author.reply(root.id, 'Revoked'), false))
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
  await queue.receive(postEnvelope(await author.reply(root.id, 'Before'), false))
  await queue.flush(webhook)
  assert.equal(received.length, 0)
  await db.query('INSERT INTO channel_member (path, "userId") VALUES ($1, $2)', ['hidden', userId])
  const thread = await subscribe({ thread_id: root.id })
  await queue.receive(postEnvelope(await author.reply(root.id, 'Allowed'), false))
  await queue.flush(webhook)
  assert.deepEqual(received.map((row) => row.id).sort(), [all.id, thread.id].sort())
  await queue.receive(postEnvelope(await author.reply(root.id, 'After'), false))
  assert.equal(queue.jobs.size, 2)
  await db.query('DELETE FROM channel_member WHERE "userId" = $1', [userId])
  await queue.flush(webhook)
  assert.equal(received.length, 2)
  await events.unsubscribe({ id: thread.id })
  await queue.receive(postEnvelope(await author.post('retired', { text: 'Closing' })))
  await db.query("INSERT INTO archived_channel (path) VALUES ('retired')")
  await queue.flush(webhook)
  assert.equal(received.length, 2)
  await queue.receive(postEnvelope(await author.post('public', { text: 'Open' })))
  await queue.flush(webhook)
  assert.equal(received.length, 3)
  await queue.receive(postEnvelope(await author.post('public', { text: 'Revoke now' })))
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
    await queue.receive(postEnvelope(await author.post('announcements', { text: 'Update' })))
    assert.equal(queue.jobs.size, 1)
  }
  await next()
  await db.query('UPDATE "user" SET banned=true WHERE id=$1', [userId])
  await queue.flush(webhook)
  await db.query('UPDATE "user" SET banned=false WHERE id=$1', [userId])
  await next()
  await db.query('UPDATE "oauthClient" SET disabled=true WHERE "clientId"=$1', [token.clientId])
  await queue.flush(webhook)
  await db.query('UPDATE "oauthClient" SET disabled=false WHERE "clientId"=$1', [token.clientId])
  await next()
  await db.query('UPDATE "oauthConsent" SET scopes=$1 WHERE "userId"=$2', ['[]', userId])
  await queue.flush(webhook)
  await next()
  await db.query('UPDATE "oauthConsent" SET scopes=$1, "updatedAt"="updatedAt"+interval \'1 second\' WHERE "userId"=$2', [
    '["board:read"]',
    userId,
  ])
  await queue.flush(webhook)
  assert.equal(received.length, 0)
  await db.query('UPDATE mcp_event_subscription SET "expiresAt"=now() WHERE id=$1', [subscription.id])
  await queue.receive(postEnvelope(await author.post('announcements', { text: 'Expired' })))
  assert.equal(queue.jobs.size, 0)
})

test(
  'callback proof applies only to the same live target, does not outlive a failure and never crosses environments',
  { skip },
  async (t) => {
    const { eventConfig } = await import('./events/source.ts')
    const { verifiedEndpoint } = await import('./events/store.ts')
    const { store, subscribe, events, challenge } = await clientFor(t, 'proof')
    const sub = await subscribe()
    const { delivery } = await store.getById(sub.id)
    const {
      rows: [row],
    } = await db.query('SELECT principal FROM mcp_event_subscription WHERE id=$1', [sub.id])
    const target = { ...delivery, id: sub.id, principal: row.principal }
    assert.equal(await verifiedEndpoint(target), true)
    assert.equal(await verifiedEndpoint({ ...target, secret: 'changed' }), false)
    assert.equal(await verifiedEndpoint({ ...target, url: 'https://receiver.example.test/other' }), false)
    assert.equal(await verifiedEndpoint({ ...target, principal: 'other' }), false)
    await db.query('UPDATE mcp_event_subscription SET "lastError"=$1 WHERE id=$2', ['http_5xx', sub.id])
    assert.equal(await verifiedEndpoint(target), false)
    await events.refresh({ id: sub.id })
    assert.equal(challenge.length, 2)
    await db.query('UPDATE mcp_event_subscription SET "activatedAt"=now()-interval \'2 hours\' WHERE id=$1', [sub.id])
    assert.equal(await verifiedEndpoint(target), false)
    try {
      process.env.VERCEL_ENV = 'preview'
      process.env.VERCEL_GIT_COMMIT_REF = 'preview-one'
      const first = eventConfig().key
      process.env.VERCEL_GIT_COMMIT_REF = 'preview-two'
      assert.notEqual(first, eventConfig().key)
      assert.deepEqual((await events.list()).events, [])
      process.env.VERCEL_TARGET_ENV = 'staging'
      assert.notEqual(first, eventConfig().key)
    } finally {
      delete process.env.VERCEL_ENV
      delete process.env.VERCEL_GIT_COMMIT_REF
      delete process.env.VERCEL_TARGET_ENV
    }
  },
)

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
  await assert.rejects(bad.subscribe(), (error) => !error.message.includes('sensitive'))
  assert.equal((await db.query('SELECT id FROM mcp_event_subscription WHERE endpoint IS NOT NULL')).rowCount, 0)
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
  assert.equal((await db.query('SELECT id FROM mcp_event_subscription WHERE endpoint IS NOT NULL')).rowCount, 0)
})

test('retries preserve event IDs, stop at 410 or 413, and never retry into a revoked grant', { skip }, async (t) => {
  const { receiveEvent } = await import('./events/receive.ts')
  const queue = queueFixture()
  const { events, subscribe, webhook, received, userId } = await clientFor(t, 'receiver')
  const author = team.as('publisher')
  const sub = await subscribe({ channel: 'status' })
  const envelope = postEnvelope(await author.post('status', { text: 'Release' }))
  await assert.rejects(
    receiveEvent(envelope, async () => [{ status: 'failed' }]),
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
  assert.equal(received[0].event.eventId, envelope.event.eventId)
  for (const status of [410, 413]) {
    await queue.receive(postEnvelope(await author.post('status', { text: 'Permanent ' + status })))
    await queue.flush(async () => new Response(null, { status }))
    assert.equal(queue.jobs.size, 0)
  }
  await events.refresh({ id: sub.id })
  await queue.receive(postEnvelope(await author.post('status', { text: 'Disconnect' })))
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
  const { eventSettings, cancelWatch } = await import('./events/settings.ts')
  const { subscribe, userId, webhook, received } = await clientFor(t, 'watchowner')
  const { userId: other } = await clientFor(t, 'outsider')
  const { id } = await subscribe({ channel: 'private-later' })
  const queue = queueFixture()
  await queue.receive(postEnvelope(await team.as('admin').post('private-later', { text: 'Closing' })))
  assert.equal((await eventSettings(userId)).watches[0].target, '#private-later')
  assert.deepEqual((await eventSettings(other)).watches, [])
  assert.equal(await cancelWatch(other, id), false)
  await db.query("INSERT INTO archived_channel (path) VALUES ('private-later')")
  const settings = await eventSettings(userId)
  assert.equal(settings.watches[0].href, null)
  assert.equal(settings.watches[0].state, 'In pausa')
  assert(!JSON.stringify(settings).includes('private-later'))
  assert(!JSON.stringify(settings).includes('receiver.example.test'))
  assert.equal(await cancelWatch(userId, id), true)
  await queue.flush(webhook)
  assert.equal(received.length, 0)
  assert.deepEqual((await eventSettings(userId)).watches, [])
})

test('irrelevant upstream posts stop before a Queue write or thread lookup', { skip }, async (t) => {
  const { receiveEvent } = await import('./events/receive.ts')
  const { subscribe } = await clientFor(t, 'filters')
  const author = team.as('admin')
  const unused = () => assert.fail('Unexpected queue write')
  const message = await author.post('updates', { text: 'Root' })
  assert.equal(await receiveEvent(postEnvelope(message), unused), 204)
  await subscribe({ channel: 'updates', roots_only: true })
  const reply = await author.reply(message.id, 'Follow-up')
  assert.equal(await receiveEvent(postEnvelope(reply, false), unused), 204)
  assert.equal(await receiveEvent(postEnvelope(await author.post('elsewhere', { text: 'Different' })), unused), 204)
  const earlier = postEnvelope(message)
  earlier.event.data.created_at = 1
  assert.equal(await receiveEvent(earlier, unused), 204)
})

test('verified Connect events are bound to one board, team, connector and subscription', { skip }, async (t) => {
  const { POST } = await import('../../app/api/board/events/route.ts')
  const { subscribe, webhook, controls } = await clientFor(t, 'control')
  const queue = queueFixture()
  await subscribe({ channel: 'posts' })
  const post = await team.as('admin').post('posts', { text: 'Origin' })
  const envelope = postEnvelope(post)
  for (const data of [{ team_id: 'team_other' }, { board_name: 'other' }, { change_id: 'changed' }]) {
    const wrong = structuredClone(envelope)
    Object.assign(wrong.event.data, data)
    assert.equal(await queue.receive(wrong), 403)
  }
  assert.equal(await queue.receive({ ...envelope, subscriptionId: 'stale' }), 403)
  assert.equal(await queue.receive({ ...envelope, source: { type: 'mcp', connectorId: 'forged' } }), 403)
  const forged = new Request('https://bacheca.example.test/api/board/events', { method: 'POST', body: JSON.stringify(envelope) })
  assert.notEqual((await POST(forged)).status, 204)
  assert.equal(queue.jobs.size, 0)
  assert.equal(await queue.receive({ ...binding, deliveryId: 'gap-1', control: { type: 'gap', cursor: null } }), 204)
  await queue.flush(webhook)
  assert.equal(controls[0].type, 'gap')
  assert.equal(controls[0].truncated, true)
})

test('a provider termination stops discovery and invalidates queued traffic before sending the signed control', { skip }, async (t) => {
  const { subscribe, webhook, controls, events, received } = await clientFor(t, 'terminated')
  const queue = queueFixture()
  await subscribe({ channel: 'ending' })
  await queue.receive(postEnvelope(await team.as('admin').post('ending', { text: 'Origin' })))
  assert.equal(queue.jobs.size, 1)
  await queue.receive({ ...binding, deliveryId: 'end', control: { type: 'terminated', error: { code: -1, message: 'provider-only' } } })
  await queue.flush(webhook)
  assert.equal(received.length, 0)
  assert.equal(controls[0].type, 'terminated')
  assert(!JSON.stringify(controls).includes('provider-only'))
  assert.deepEqual((await events.list()).events, [])
  await assert.rejects(subscribe({ channel: 'ending' }))
})

test('the admin binds one root Connect intent across retries, consent, pending activation and upstream cleanup', { skip }, async () => {
  const { manageSource } = await import('./events/manage.ts')
  const { activeSourceId, eventConfig, resolvedSource, sourceLookup, savedSource, recordSource } = await import('./events/source.ts')
  const { terminateSource } = await import('./events/queue.ts')
  const queue = queueFixture()
  const ids = new Set()
  let authorizationRequired = true
  let canReceive = false
  let interrupted = true
  let cleanupPending = true
  let remote
  const provider = {
    async discover(connector, scope) {
      assert.equal(connector, 'oauth/test')
      assert.equal(scope.mcpUrl, 'https://mcp.vercel.com')
      assert.deepEqual(scope.tokenParams, { subject: { type: 'user', id: 'user-admin' } })
      return { status: authorizationRequired ? 'needs_auth' : 'supported' }
    },
    async catalog(_connector, scope) {
      assert.equal(scope.mcpUrl, 'https://mcp.vercel.com')
      if (!scope.cursor) return { events: [{ name: 'other', delivery: ['webhook'] }], nextCursor: 'page-two' }
      assert.equal(scope.cursor, 'page-two')
      return { events: [{ name, delivery: canReceive ? ['webhook'] : ['poll'] }] }
    },
    async authorize(_connector, params, options) {
      assert.equal(params.subject.id, 'user-admin')
      assert.equal(options.callbackUrl, 'http://localhost:3000/settings/agents')
      return { url: 'https://consent.example.test/authorize' }
    },
    async subscribe(_connector, request) {
      ids.add(request.idempotencyKey)
      assert.equal(request.name, name)
      assert.equal(request.ttlMs, null)
      assert.deepEqual(request.arguments, { board: 'test', team_id: 'team_test' })
      assert.equal(request.destination.path, '/api/board/events')
      remote = {
        ...request,
        subject: request.tokenParams.subject,
        id: 'new_watch',
        connectorId: 'conn_test',
        expiresAt: null,
        status: 'pending',
      }
      if (interrupted) {
        interrupted = false
        throw new Error('interrupted')
      }
      return remote
    },
    async inspect(_connector, params) {
      assert.deepEqual(params, { id: 'new_watch', expectedSubject: { type: 'user', id: 'user-admin' } })
      return { ...remote, status: 'active' }
    },
    async stop(_connector, params) {
      assert.equal(params.expectedSubject.id, 'user-admin')
      return { status: 'stopped', cleanupStatus: cleanupPending ? 'pending' : 'complete' }
    },
    terminate: (id) => terminateSource(id, queue.publish),
  }
  await db.query('DELETE FROM mcp_event_source WHERE key=$1', [workspaceKey])
  const config = eventConfig()
  const manage = (action) => manageSource('user-admin', action, provider)
  await assert.rejects(manageSource('user-guest', 'start', provider), /Forbidden/)
  assert.equal((await manage('start')).status, 'needs_auth')
  assert.equal(await savedSource(config), null)
  authorizationRequired = false
  assert.equal((await manage('start')).status, 'unsupported')
  assert.equal(await savedSource(config), null)
  assert.equal(ids.size, 0)
  canReceive = true
  await assert.rejects(manage('start'), /interrupted/)
  assert.equal((await manage('start')).status, 'pending')
  assert.equal(ids.size, 1)
  const source = await resolvedSource(config, provider.inspect)
  assert.equal(source.status, 'active')
  assert.equal((await manage('check')).status, 'active')
  assert.equal((await manage('start')).status, 'active')
  assert.equal(ids.size, 1)
  assert.equal(await activeSourceId(), 'new_watch')
  const current = await provider.inspect(config.connector, sourceLookup(source))
  await assert.rejects(recordSource({ ...config, projectId: 'other' }, source, current))
  await assert.rejects(recordSource({ ...config, environment: 'other' }, source, current))
  await assert.rejects(recordSource(config, source, { ...current, subject: { type: 'user', id: 'someone-else' } }))
  assert.equal((await manage('stop')).status, 'stopping')
  assert.equal(await activeSourceId(), null)
  cleanupPending = false
  assert.equal((await manage('stop')).status, 'stopped')
  assert.equal(await recordSource(config, source, current), null)
})
