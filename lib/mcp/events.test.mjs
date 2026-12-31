import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, mock, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import { createMCPClient, experimental_createMCPEventWebhook } from '@ai-sdk/mcp'
import { Webhook } from 'standardwebhooks'

import { INTERNAL } from '../spaces/identity.ts'
import { withLocalQueueBroker } from '../testing/environment.mjs'
import { connectRpc } from '../testing/mcp.mjs'
import { ageCallbackProof, expireSubscription } from '../testing/time.mjs'
import {
  archiveChannel,
  createMember,
  grantAccess,
  joinChannel,
  joinSpace,
  leaveChannel,
  registerChannel,
  reinstate,
  renewConsent,
  setClientDisabled,
  setConsentScopes,
  suspend,
  testWorkspace,
  withdrawConsent,
  INTERNAL_SPACE,
} from '../testing/workspace.mjs'

const changes = []
const { db, team } = await testWorkspace({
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
  watch: { 't-board': { tail: '', run: ({ event }) => changes.push(event) } },
})
const name = 'messageboard.message.posted'
const taskEvent = 't-board.task.changed'

withLocalQueueBroker({ after })
before(async () => await createMember(db, 'admin'))

const observed = async (message, type = 'message.posted', end = Date.now() + 3000) => {
  const event = changes.find((item) => item.type === type && item.message?.id === message.id)
  if (event) {
    return event
  }
  await delay(5)
  assert.ok(Date.now() < end, `Board did not emit ${type} for ${message.id}`)
  return await observed(message, type, end)
}

const clientStore = () => {
  const values = new Map()
  return {
    get: (key) => values.get(key),
    getById: (id) => [...values.values()].find((value) => value.id === id),
    set: (value) => values.set(value.key, value),
    update: (key, patch) => values.set(key, { ...values.get(key), ...patch }),
    delete: (key) => values.delete(key),
  }
}

const clientFor = async (t, handle, intercept, supplied) => {
  const { checkGrant } = await import('./grant.ts')
  const { createTBoardHandler } = await import('./server.ts')
  const userId = supplied?.userId ?? (await createMember(db, handle))
  const token = supplied ?? (await grantAccess(db, userId, `client-${handle}`, INTERNAL, ['board:read']))
  const grant = await checkGrant(token)
  const store = clientStore()
  const received = []
  const webhook = experimental_createMCPEventWebhook({
    store,
    onEvent: ({ subscription, event }) => {
      received.push({ id: subscription.id, event })
    },
  })
  const challenge = []
  const handler = createTBoardHandler(async (request) => {
    challenge.push(request.clone())
    return await (intercept ? intercept(request, webhook) : webhook(request))
  })
  const auth = {
    clientId: token.clientId,
    scopes: grant.scopes,
    token: 'test',
    extra: { token },
  }
  const client = await createMCPClient({
    transport: {
      type: 'http',
      url: 'https://t-board.example.test/api/mcp',
      fetch: async (url, init) => {
        const request = new Request(url, init)
        request.auth = auth
        return await handler(request)
      },
    },
    experimental_events: { store },
  })
  t.after(async () => {
    await client.close()
    await withdrawConsent(db, userId, token.clientId)
  })
  const events = client.experimental_events
  const subscribe = async (args = {}, options = {}) =>
    await events.subscribe({
      name,
      arguments: args,
      delivery: { mode: 'webhook', url: 'https://receiver.example.test/events?endpoint=private' },
      ...options,
    })
  return { client, events, subscribe, webhook, token, store, challenge, received, userId, auth }
}

const queueFixture = () => {
  const jobs = new Map()
  const receive = async (event) => {
    const { handleBoardEvent } = await import('../board-events.ts')
    const { queue, BOARD_EVENT_TOPIC } = await import('../queue.ts')
    const broker = mock.method(queue, 'send', (topic, payload, { idempotencyKey }) => {
      assert.equal(topic, BOARD_EVENT_TOPIC)
      assert.ok(!payload.includes('channel_name'))
      jobs.set(idempotencyKey, payload)
      return { messageId: idempotencyKey }
    })
    try {
      await handleBoardEvent(event)
    } finally {
      broker.mock.restore()
    }
  }
  const flush = async (transport, attempt = 1) => {
    const { dispatch } = await import('./events/dispatch.ts')
    await Array.fromAsync(jobs, async ([key, payload]) => {
      await dispatch(payload, attempt, transport)
      jobs.delete(key)
    })
  }
  return { jobs, receive, flush }
}

test('a generic JSON-RPC client discovers both capability names and uses signed webhooks with a read-only grant', async () => {
  const { createTBoardHandler } = await import('./server.ts')
  const secret = `whsec_${randomBytes(32).toString('base64')}`
  const delivery = { mode: 'webhook', url: 'https://other.example.test/receive' }
  const key = { name, arguments: { channel: 'handoffs' }, delivery }
  const webhook = new Webhook(secret)
  const notices = []
  const receive = async (request) => {
    assert.equal(request.url, delivery.url)
    const body = webhook.verify(await request.text(), Object.fromEntries(request.headers))
    if (body.type === 'verification') {
      return Response.json({ challenge: body.challenge })
    }
    notices.push({ subscription: request.headers.get('x-mcp-subscription-id'), body })
    return new Response(null, { status: 204 })
  }
  const protocolVersion = '2025-11-25'
  const rpc = await connectRpc(db, 'generic', ['board:read'], createTBoardHandler(receive), protocolVersion)
  const { capabilities } = await rpc('initialize', { protocolVersion, capabilities: {}, clientInfo: { name: 'generic', version: '1' } })
  assert.deepEqual(capabilities.events, {})
  assert.deepEqual(capabilities.extensions['io.modelcontextprotocol/events'], {})
  const catalog = await rpc('events/list')
  assert.deepEqual(catalog.events.map((entry) => entry.name).toSorted(), [name, taskEvent].toSorted())
  const registration = { ...key, delivery: { ...delivery, secret } }
  const { id } = await rpc('events/subscribe', registration)
  const { id: renewed } = await rpc('events/subscribe', { ...registration, ttlMs: 120_000 })
  assert.equal(renewed, id)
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

test('AI SDK discovers Board events and verifies challenges, filtered deliveries, refresh and cancellation', async (t) => {
  const reader = await clientFor(t, 'observer')
  const { events, subscribe, received, challenge, webhook, store } = reader
  const queue = queueFixture()
  const { events: catalog } = await events.list()
  assert.deepEqual(catalog.map((event) => event.name).toSorted(), [name, taskEvent].toSorted())
  assert.deepEqual(catalog[0].delivery, ['webhook'])
  assert.ok(catalog[0].inputSchema.properties.thread_id)
  assert.ok(catalog[0].payloadSchema.properties.message_id)
  assert.equal(catalog[0].payloadSchema.properties.text, undefined)
  const author = team.as('publisher')
  const roots = await subscribe({ channel: 'reports', roots_only: true })
  assert.ok(roots.id.startsWith('sub_'))
  assert.equal(roots.cursor, null)
  assert.equal(roots.truncated, false)
  assert.equal(challenge.length, 1)
  assert.ok(challenge[0].headers.get('webhook-signature').startsWith('v1,'))
  const {
    rows: [saved],
  } = await db.$client.query('SELECT * FROM mcp_event_subscription WHERE id=$1', [roots.id])
  assert.ok(!JSON.stringify(saved).includes('receiver.example.test'))
  const { delivery } = await store.getById(roots.id)
  assert.ok(!JSON.stringify(saved).includes(delivery.secret))
  const root = await author.post('reports', { text: 'Confidential report' })
  const envelope = await observed(root)
  await queue.receive(envelope)
  await queue.receive(envelope)
  assert.equal(queue.jobs.size, 1)
  await queue.flush(webhook)
  assert.equal(received[0].id, roots.id)
  assert.deepEqual(received[0].event.data, {
    space: 'internal',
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
  assert.ok(Date.parse(thread.refreshBefore) >= Date.now() + 55_000)
  const proofs = challenge.length
  const { id: refreshed } = await events.refresh({ id: thread.id })
  assert.equal(refreshed, thread.id)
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

test('access is checked again after queuing, including a wildcard, private thread, archive and revoked grant', async (t) => {
  const { openChannel } = await import('../channels/manage.ts')
  const author = team.as('admin')
  const {
    channel: { path },
  } = await openChannel(INTERNAL_SPACE, 'hidden', { userId: 'user-admin', isPrivate: true })
  const root = await author.post(path, { text: 'Confidential' })
  const { userId, token, subscribe, events, webhook, received, challenge } = await clientFor(t, 'guest')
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
  await joinChannel(db, path, userId)
  const thread = await subscribe({ thread_id: root.id })
  await queue.receive(await observed(await author.reply(root.id, 'Allowed')))
  await queue.flush(webhook)
  assert.deepEqual(
    received.map((row) => row.id).toSorted((a, b) => a.localeCompare(b)),
    [all.id, thread.id].toSorted((a, b) => a.localeCompare(b))
  )
  await queue.receive(await observed(await author.reply(root.id, 'After')))
  assert.equal(queue.jobs.size, 2)
  await leaveChannel(db, path, userId)
  await queue.flush(webhook)
  assert.equal(received.length, 2)
  await events.unsubscribe({ id: thread.id })
  await queue.receive(await observed(await author.post('retired', { text: 'Closing' })))
  await archiveChannel(db, 'retired')
  await queue.flush(webhook)
  assert.equal(received.length, 2)
  await queue.receive(await observed(await author.post('retired', { text: 'Archived' })))
  assert.equal(queue.jobs.size, 0)
  await queue.receive(await observed(await author.post('public', { text: 'Open' })))
  await queue.flush(webhook)
  assert.equal(received.length, 3)
  await queue.receive(await observed(await author.post('public', { text: 'Revoke now' })))
  await withdrawConsent(db, userId, token.clientId)
  const { rowCount } = await db.$client.query('SELECT id FROM mcp_event_subscription WHERE id=$1', [all.id])
  assert.equal(rowCount, 0)
  await queue.flush(webhook)
  assert.equal(received.length, 3)
})

test('expiring, disabling, narrowing or replacing a grant cannot resurrect a queued delivery', async (t) => {
  const { userId, token, subscribe, webhook, received } = await clientFor(t, 'shortlived')
  const author = team.as('publisher')
  const queue = queueFixture()
  const subscription = await subscribe({ channel: 'announcements' })
  const queueUpdate = async () => {
    await queue.receive(await observed(await author.post('announcements', { text: 'Update' })))
    assert.equal(queue.jobs.size, 1)
  }
  await queueUpdate()
  await suspend(db, userId)
  await queue.flush(webhook)
  await reinstate(db, userId)
  await queueUpdate()
  await setClientDisabled(db, token.clientId, true)
  await queue.flush(webhook)
  await setClientDisabled(db, token.clientId, false)
  await queueUpdate()
  await setConsentScopes(db, userId, [])
  await queue.flush(webhook)
  await queue.receive(await observed(await author.post('announcements', { text: 'Read access withdrawn' })))
  assert.equal(queue.jobs.size, 0)
  await setConsentScopes(db, userId, ['board:read'])
  await queueUpdate()
  await renewConsent(db, userId, ['board:read'])
  await queue.flush(webhook)
  assert.equal(received.length, 0)
  await expireSubscription(db, subscription.id)
  await queue.receive(await observed(await author.post('announcements', { text: 'Expired' })))
  assert.equal(queue.jobs.size, 0)
})

test('a refresh reuses a recent callback proof only for the same secret and asks again after a failure or an hour', async () => {
  const { createTBoardHandler } = await import('./server.ts')
  const secrets = [`whsec_${randomBytes(32).toString('base64')}`, `whsec_${randomBytes(32).toString('base64')}`]
  const delivery = { mode: 'webhook', url: 'https://proof.example.test/receive' }
  const challenges = []
  const receive = async (request) => {
    const raw = await request.text()
    const headers = Object.fromEntries(request.headers)
    for (const secret of secrets) {
      try {
        const body = new Webhook(secret).verify(raw, headers)
        if (body.type !== 'verification') {
          return new Response(null, { status: 503 })
        }
        challenges.push(secret)
        return Response.json({ challenge: body.challenge })
      } catch {
        continue
      }
    }
    return new Response(null, { status: 401 })
  }
  const rpc = await connectRpc(db, 'prover', ['board:read'], createTBoardHandler(receive), '2025-11-25')
  const registration = (secret) => ({ name, arguments: { channel: 'proofs' }, delivery: { ...delivery, secret } })
  const { id } = await rpc('events/subscribe', registration(secrets[0]))
  assert.deepEqual(challenges, [secrets[0]])
  const { id: repeated } = await rpc('events/subscribe', registration(secrets[0]))
  assert.equal(repeated, id)
  assert.equal(challenges.length, 1)
  const { id: rotated } = await rpc('events/subscribe', registration(secrets[1]))
  assert.equal(rotated, id)
  assert.deepEqual(challenges, [secrets[0], secrets[1]])
  const queue = queueFixture()
  await queue.receive(await observed(await team.as('publisher').post('proofs', { text: 'Undeliverable' })))
  await assert.rejects(queue.flush(receive))
  await rpc('events/subscribe', registration(secrets[1]))
  assert.equal(challenges.length, 3)
  await ageCallbackProof(db, id)
  await rpc('events/subscribe', registration(secrets[1]))
  assert.equal(challenges.length, 4)
})

test('the optional Vercel Firewall check limits a person across agents, hides who it is and fails closed on a missing rule', async (t) => {
  const { checkChallengeLimit } = await import('./events/webhook.ts')
  const { getPrincipal } = await import('./events/policy.ts')
  const { auth, userId } = await clientFor(t, 'limited')
  const second = await clientFor(t, 'limited', undefined, await grantAccess(db, userId, 'client-limited-second', INTERNAL, ['board:read']))
  const stranger = await clientFor(t, 'unlimited')
  const principal = await getPrincipal(auth)
  const keyFor = async (owner) => {
    const keys = []
    await checkChallengeLimit(owner, (id, options) => {
      assert.equal(id, 'test-rule')
      assert.equal(options.headers.host, 'localhost:3000')
      assert.ok(!JSON.stringify(options).includes(userId))
      keys.push(options.rateLimitKey)
      return { rateLimited: false }
    })
    return keys[0]
  }
  try {
    process.env.BOARD_EVENTS_RATE_LIMIT_ID = 'test-rule'
    const key = await keyFor(principal)
    assert.ok(key)
    assert.equal(await keyFor(await getPrincipal(second.auth)), key)
    assert.notEqual(await keyFor(await getPrincipal(stranger.auth)), key)
    await Array.fromAsync([{ rateLimited: true }, { rateLimited: false, error: 'not-found' }], async (answer) => {
      await assert.rejects(
        checkChallengeLimit(principal, () => answer),
        { code: -32_013 }
      )
    })
  } finally {
    delete process.env.BOARD_EVENTS_RATE_LIMIT_ID
  }
})

test('a late callback or a failed challenge never activates a cancelled or unverified destination', async (t) => {
  const { agentWatches } = await import('../../app/settings/agents/watches.ts')
  const { cancelWatch } = await import('./events/watches.ts')
  const bad = await clientFor(t, 'denied', () => Response.json({ challenge: 'wrong', leak: 'sensitive' }))
  await assert.rejects(bad.subscribe(), (error) => !error.message.includes('sensitive'))
  assert.deepEqual(await agentWatches(bad.userId), [])
  let cancelled = false
  const reader = await clientFor(t, 'cancel', async (request, handler) => {
    cancelled = await cancelWatch('user-cancel', request.headers.get('x-mcp-subscription-id'))
    return handler(request)
  })
  await assert.rejects(reader.subscribe())
  assert.equal(cancelled, true)
  assert.deepEqual(await agentWatches(reader.userId), [])
})

test('retries preserve event IDs, stop at 410 or 413, and never retry into a revoked grant', async (t) => {
  const { handleBoardEvent } = await import('../board-events.ts')
  const broker = await import('../queue.ts')
  const queue = queueFixture()
  const { events, subscribe, webhook, received, userId, token } = await clientFor(t, 'receiver')
  const author = team.as('publisher')
  const sub = await subscribe({ channel: 'status' })
  const envelope = await observed(await author.post('status', { text: 'Release' }))
  const outage = t.mock.method(broker.queue, 'send', async () => await Promise.reject(new Error('broker unavailable')))
  await assert.rejects(handleBoardEvent(envelope), /broker unavailable/u)
  outage.mock.restore()
  await queue.receive(envelope)
  const headers = []
  await assert.rejects(
    queue.flush((request) => {
      headers.push(request.headers.get('webhook-id'))
      return new Response(null, { status: 503 })
    }),
    /unavailable/u
  )
  assert.equal(queue.jobs.size, 1)
  await queue.flush(async (request) => {
    headers.push(request.headers.get('webhook-id'))
    return await webhook(request)
  }, 2)
  assert.equal(headers[0], headers[1])
  assert.equal(received.length, 1)
  await Array.fromAsync([410, 413], async (status) => {
    await queue.receive(await observed(await author.post('status', { text: `Permanent ${status}` })))
    await queue.flush(() => new Response(null, { status }))
    assert.equal(queue.jobs.size, 0)
  })
  await events.refresh({ id: sub.id })
  await queue.receive(await observed(await author.post('status', { text: 'Disconnect' })))
  await assert.rejects(queue.flush(() => new Response(null, { status: 429 })))
  await withdrawConsent(db, userId, token.clientId)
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
  for (const ip of ['8.8.8.8', '2606:4700:4700::1111']) {
    assert.equal(publicAddress(ip), true)
  }
  const urls = ['https://[::1]', 'https://localhost', 'https://metadata.internal', 'https://2130706433', 'http://example.test/']
  await Promise.all(
    urls.map(async (url) => {
      await assert.rejects(postPublic(new Request(url)), /Invalid callback/u)
    })
  )
})

test('subscription settings belong to their authorizer and hide channels lost after activation', async (t) => {
  const { agentWatches } = await import('../../app/settings/agents/watches.ts')
  const { cancelWatch } = await import('./events/watches.ts')
  const { subscribe, userId, webhook, received } = await clientFor(t, 'watchowner')
  const { userId: other } = await clientFor(t, 'outsider')
  const { id } = await subscribe({ channel: 'private-later' })
  const queue = queueFixture()
  await queue.receive(await observed(await team.as('admin').post('private-later', { text: 'Closing' })))
  const [watch] = await agentWatches(userId)
  assert.equal(watch.target, '#private-later')
  assert.deepEqual(await agentWatches(other), [])
  assert.equal(await cancelWatch(other, id), false)
  await archiveChannel(db, 'private-later')
  const watches = await agentWatches(userId)
  assert.equal(watches[0].href, null)
  assert.equal(watches[0].state, 'Paused')
  assert.ok(!JSON.stringify(watches).includes('private-later'))
  assert.ok(!JSON.stringify(watches).includes('receiver.example.test'))
  assert.equal(await cancelWatch(userId, id), true)
  await queue.flush(webhook)
  assert.equal(received.length, 0)
  assert.deepEqual(await agentWatches(userId), [])
})

test('posts outside every subscription and events older than it never reach the queue', async (t) => {
  const { subscribe } = await clientFor(t, 'filters')
  const author = team.as('admin')
  const queue = queueFixture()
  const unused = async (event) => {
    await queue.receive(event)
    assert.equal(queue.jobs.size, 0, 'Unexpected queue write')
  }
  const message = await author.post('updates', { text: 'Root' })
  await unused(await observed(message))
  await subscribe({ channel: 'updates', roots_only: true })
  const reply = await author.reply(message.id, 'Follow-up')
  await unused(await observed(reply))
  await unused(await observed(await author.post('elsewhere', { text: 'Different' })))
  const earlier = await observed(message)
  const old = { ...earlier, createdAt: new Date(1).toISOString() }
  await unused(old)
})

test('a dependent task wakes a ready-only MCP client with the Board result available in the same thread', async (t) => {
  const { agentWatches } = await import('../../app/settings/agents/watches.ts')
  const { subscribe, webhook, received, events, userId } = await clientFor(t, 'reviewer')
  const author = team.as('publisher')
  const queue = queueFixture()
  const { events: listed } = await events.list()
  const catalog = listed.find((entry) => entry.name === taskEvent)
  assert.ok(catalog.inputSchema.properties.state)
  assert.ok(!catalog.inputSchema.properties.roots_only)
  assert.ok(!catalog.payloadSchema.properties.result)
  const opts = { name: taskEvent }
  await assert.rejects(subscribe({ roots_only: true }, opts))
  await assert.rejects(subscribe({ state: 'anything' }, opts))
  const ready = await subscribe({ channel: 'editorial', state: 'ready' }, opts)
  const { task: first } = await author.tasks.create('editorial', { text: 'Write the confidential document' })
  const { task: second } = await author.tasks.create('editorial', { text: 'Review it', needs: [first.id] })
  const thread = await subscribe({ thread_id: second.id }, opts)
  const watches = await agentWatches(userId)
  assert.equal(watches.find((watch) => watch.id === ready.id).scope, 'Ready tasks')
  assert.equal(watches.find((watch) => watch.id === thread.id).scope, 'Task updates')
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
  assert.deepEqual(
    received.map((row) => row.id).toSorted((a, b) => a.localeCompare(b)),
    [thread.id, ready.id].toSorted((a, b) => a.localeCompare(b))
  )
  assert.equal(new Set(received.map((row) => row.event.eventId)).size, 1)
  for (const { event } of received) {
    assert.equal(event.name, taskEvent)
    assert.equal(event.data.kind, 'task.ready')
    assert.equal(event.data.state, 'ready')
    assert.equal(event.data.thread_id, second.id)
    assert.equal(event.data.message_id, second.id)
    assert.deepEqual(Object.keys(event.data).toSorted(), [
      'change_id',
      'channel_name',
      'created_at',
      'kind',
      'message_id',
      'space',
      'state',
      'thread_id',
    ])
    assert.ok(!JSON.stringify(event).includes('Secret'))
  }
  const { message: finished } = await team.thread(first.id)
  assert.equal(finished.task.result, 'Secret predecessor result')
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

test('queued task changes cannot outlive private membership, their workspace, cancellation or consent', async (t) => {
  const { openChannel } = await import('../channels/manage.ts')
  const { subscribe, userId, token, webhook, received, challenge } = await clientFor(t, 'inspector')
  const admin = team.as('admin')
  const channel = 'restricted-queue'
  const {
    channel: { path },
  } = await openChannel(INTERNAL_SPACE, channel, { userId: 'user-admin', isPrivate: true })
  const queue = queueFixture()
  const options = { name: taskEvent }
  await assert.rejects(subscribe({ channel }, options))
  assert.equal(challenge.length, 0)
  await joinChannel(db, path, userId)
  const specific = await subscribe({ channel }, options)
  await subscribe({}, options)
  const { task } = await admin.tasks.create(path, { text: 'Draft' })
  await queue.receive(await observed(task, 'task.created'))
  assert.equal(queue.jobs.size, 2)
  const { agentWatches } = await import('../../app/settings/agents/watches.ts')
  const { cancelWatch } = await import('./events/watches.ts')
  const otherBranch = new Map(queue.jobs)
  try {
    process.env.VERCEL_ENV = 'preview'
    process.env.VERCEL_GIT_COMMIT_REF = 'unrelated'
    assert.deepEqual(await agentWatches(userId), [])
    assert.equal(await cancelWatch(userId, specific.id), false)
    await queue.flush(webhook)
    assert.equal(received.length, 0)
  } finally {
    delete process.env.VERCEL_ENV
    delete process.env.VERCEL_GIT_COMMIT_REF
  }
  for (const [key, job] of otherBranch) {
    queue.jobs.set(key, job)
  }
  await leaveChannel(db, path, userId)
  await queue.flush(webhook)
  assert.equal(received.length, 0)
  const { task: hidden } = await admin.tasks.create(path, { text: 'Hidden' })
  await queue.receive(await observed(hidden, 'task.created'))
  assert.equal(queue.jobs.size, 0)
  await joinChannel(db, path, userId)
  await admin.tasks.claim(task.id)
  await queue.receive(await observed(task, 'task.claimed'))
  assert.equal(await cancelWatch(userId, specific.id), true)
  await queue.flush(webhook)
  assert.equal(received.length, 1)
  assert.notEqual(received[0].id, specific.id)
  const { task: next } = await admin.tasks.create(path, { text: 'Draft 2' })
  await queue.receive(await observed(next, 'task.created'))
  await withdrawConsent(db, userId, token.clientId)
  await queue.flush(webhook)
  assert.equal(received.length, 1)
})

test('a wildcard watches exactly one customer and stops at pause or revocation before webhook delivery', async (t) => {
  const { createPilot, connectIn } = await import('../testing/spaces.mjs')
  const { changeStatus, setConnection } = await import('../spaces/manage.ts')
  const a = await createPilot(db, 'Aurora', 'giorgio', 'elena')
  const b = await createPilot(db, 'Borealis', 'roberto', 'alice')
  const { token } = await connectIn(db, a.space, a.customer, 'observer', ['board:read'])
  const watcher = await clientFor(t, a.customer.handle, undefined, token)
  const internal = await clientFor(t, 'staff')
  await assert.rejects(watcher.subscribe({ channel: 'handoffs' }))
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
  await post('general')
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

const copyIn = async (space, path) => {
  await registerChannel(db, { path, name: 'copy', spaceId: space.id })
  return path
}

test('a watch on copy in one space hears nothing from the copy of another', async (t) => {
  const { agentWatches } = await import('../../app/settings/agents/watches.ts')
  const { createPilot, connectIn } = await import('../testing/spaces.mjs')
  const a = await createPilot(db, 'Cassiopeia', 'otto', 'livia')
  const b = await createPilot(db, 'Daedalus', 'nora', 'piero')
  const otto = a.studio
  await joinSpace(db, otto.userId, b.space.id, 'team')
  const paths = {
    cassiopeia: await copyIn(a.space, `${a.path}/1a2b3c4d`),
    daedalus: await copyIn(b.space, `${b.path}/2a3b4c5d`),
    internal: await copyIn(INTERNAL_SPACE, 'general/0a1b2c3d'),
  }
  const { token: first } = await connectIn(db, a.space, otto, 'lookout', ['board:read'])
  const { token: second } = await connectIn(db, b.space, otto, 'lookout', ['board:read'])
  const watchers = {
    cassiopeia: await clientFor(t, 'otto', undefined, first),
    daedalus: await clientFor(t, 'otto', undefined, second),
    internal: await clientFor(t, 'colleague'),
  }
  await Array.fromAsync(Object.values(watchers), async ({ subscribe }) => await subscribe({ channel: 'copy' }))
  const queue = queueFixture()
  const heard = async (path) => {
    const message = await team.as('otto').post(path, { text: 'Draft' })
    await queue.receive(await observed(message))
    assert.equal(queue.jobs.size, 1, path)
    await queue.flush(async (request) => {
      const id = request.headers.get('x-mcp-subscription-id')
      const [, target] = Object.entries(watchers).find(([, { store }]) => store.getById(id))
      return await target.webhook(request)
    })
    return message.id
  }
  const posted = {}
  await Array.fromAsync(Object.entries(paths), async ([space, path]) => {
    posted[space] = await heard(path)
  })
  for (const [space, { received }] of Object.entries(watchers)) {
    assert.deepEqual(
      received.map(({ event }) => event.data.message_id),
      [posted[space]],
      space
    )
  }
  await assert.rejects(watchers.cassiopeia.subscribe({ thread_id: posted.daedalus }))
  await assert.rejects(watchers.cassiopeia.subscribe({ channel: 'general', thread_id: posted.cassiopeia }))
  await watchers.cassiopeia.subscribe({ channel: 'copy', thread_id: posted.cassiopeia })
  const links = async (userId) => {
    const watches = await agentWatches(userId)
    return watches.map(({ target, href }) => ({ target, href }))
  }
  assert.deepEqual(await links(otto.userId), [
    { target: '#copy', href: `/spaces/${a.path}/c/copy` },
    { target: '#copy', href: `/spaces/${b.path}/c/copy` },
    { target: '#copy', href: `/spaces/${a.path}/open/${posted.cassiopeia}` },
  ])
  assert.deepEqual(await links(watchers.internal.userId), [{ target: '#copy', href: '/spaces/internal/c/copy' }])
})

test('a notice carries the name, never the path', async (t) => {
  const { decodeJob } = await import('./events/queue.ts')
  const path = 'general/3a4b5c6d'
  await registerChannel(db, { path, name: 'notices' })
  const { subscribe, webhook, received } = await clientFor(t, 'reader')
  const author = team.as('publisher')
  const queue = queueFixture()
  const root = await author.post(path, { text: 'Draft' })
  const { id } = await subscribe({ thread_id: root.id })
  await subscribe({ channel: 'notices' }, { name: taskEvent })
  const { rows } = await db.$client.query('SELECT arguments FROM mcp_event_subscription WHERE id=$1', [id])
  assert.deepEqual(rows[0].arguments, { space: 'internal', thread_id: root.id, channel: 'notices' })
  await queue.receive(await observed(await author.reply(root.id, 'Second draft')))
  const { task } = await author.tasks.create(path, { text: 'Review' })
  await queue.receive(await observed(task, 'task.created'))
  assert.equal(queue.jobs.size, 2)
  const jobs = await Promise.all([...queue.jobs.values()].map(decodeJob))
  await queue.flush(webhook)
  assert.deepEqual(
    received.map(({ event }) => event.data.channel_name),
    ['notices', 'notices']
  )
  assert.ok(!JSON.stringify([jobs, received]).includes(path))
})

const departures = {
  'whoever is removed from a space': async ({ studio, path }, person) => {
    const { removeMember } = await import('../spaces/manage.ts')
    await removeMember(studio.userId, path, person.userId)
  },
  'whoever works in a space that is paused': async ({ studio, path }) => {
    const { changeStatus } = await import('../spaces/manage.ts')
    await changeStatus(studio.userId, path, 'paused')
  },
  'whoever works in a space that is archived': async ({ studio, path }, _, task) => {
    const { changeStatus } = await import('../spaces/manage.ts')
    await team.as(studio.handle).tasks.cancel(task, 'No longer needed')
    await changeStatus(studio.userId, path, 'archived')
  },
}

for (const [index, [who, leave]] of Object.entries(departures).entries()) {
  test(`${who} with a thread open, scheduled messages, a claimed task and a queued event gets nothing more and sends nothing`, async (t) => {
    const { addColleague, connectIn, createPilot } = await import('../testing/spaces.mjs')
    const { openSession } = await import('../spaces/session.ts')
    const pilot = await createPilot(db, `Exit ${index}`, `guide-${index}`, `guest-${index}`)
    const { studio, space, path } = pilot
    const person = await addColleague(db, space, `leaving-${index}`)
    const { call, token } = await connectIn(db, space, person, 'shuttle')
    const { subscribe, webhook, received } = await clientFor(t, person.handle, undefined, token)
    await subscribe()
    const author = team.as(studio.handle)
    const { task } = await author.tasks.create(path, { text: 'Reread the draft' })
    const { claim } = await call('claim_task', { id: task.id })
    const { schedule } = await call('schedule_message', { channel: 'general', text: 'Tomorrow the draft', in: '1d' })
    const { id: reminder } = await team.as(person.handle).schedule(path, { text: 'Reminder', in: '1d' })
    const queue = queueFixture()
    await queue.receive(await observed(await author.reply(task.id, 'Before the exit')))
    assert.equal(queue.jobs.size, 1)

    await leave(pilot, person, task.id)

    const late = await author.reply(task.id, 'After the exit')
    await queue.flush(webhook)
    await queue.receive(await observed(late))
    assert.equal(queue.jobs.size, 0)
    assert.deepEqual(received, [])
    assert.equal(await openSession(person, path), null)
    const { error: closed } = await call('read_thread', { id: task.id })
    const { error: refused } = await call('complete_task', { id: task.id, epoch: claim.epoch, result: 'Three notes' })
    assert.deepEqual([closed.code, refused.code], ['unauthorized', 'unauthorized'])
    const schedules = await team.schedules({})
    assert.deepEqual(
      schedules.filter(({ id }) => [schedule.id, reminder].includes(id)),
      []
    )
  })
}
