import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { createMCPClient, experimental_createMCPEventWebhook } from '@ai-sdk/mcp'

import { INTERNAL } from '../spaces/model.ts'
import { withLocalQueueBroker } from '../testing/environment.mjs'
import { boardEvents, signedWebhook } from '../testing/events.mjs'
import { authOf, connectRpc } from '../testing/mcp.mjs'
import { pluck } from '../testing/pluck.mjs'
import { connectIn, createPilot } from '../testing/spaces.mjs'
import { ageCallbackProof, expireSubscription } from '../testing/time.mjs'
import {
  archiveChannel,
  createMember,
  grantAccess,
  joinChannel,
  leaveChannel,
  reinstate,
  renewConsent,
  setClientDisabled,
  setConsentScopes,
  suspend,
  testWorkspace,
  withdrawConsent,
} from '../testing/workspace.mjs'

const { seen, observed } = boardEvents()
const { db, team, rootOf } = await testWorkspace({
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
  watch: { 't-board': { tail: '', run: ({ event }) => seen.push(event) } },
})
withLocalQueueBroker({ after })
await createMember(db, 'admin')
const { agentWatches } = await import('../../app/settings/agents/watches.ts')
const { handleBoardEvent } = await import('../board-events.ts')
const { openChannel } = await import('../channels/directory.ts')
const { BOARD_EVENT_TOPIC, queue: broker } = await import('../queue.ts')
const { changeStatus, setConnection } = await import('../spaces/manage.ts')
const { dispatch } = await import('./events/dispatch.ts')
const { getPrincipal } = await import('./events/policy.ts')
const { cancelWatch } = await import('./events/watches.ts')
const { checkChallengeLimit, postPublic, publicAddress } = await import('./events/webhook.ts')
const { createTBoardHandler } = await import('./server.ts')

const name = 'messageboard.message.posted'
const taskEvent = 't-board.task.changed'
const protocolVersion = '2025-11-25'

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

const tokenFor = async (handle) => await grantAccess(db, await createMember(db, handle), `client-${handle}`, INTERNAL, ['board:read'])

const answering = (status) => () => new Response(null, { status })

const clientFor = async (t, token, respond = async (request, webhook) => await webhook(request)) => {
  const auth = await authOf(token)
  const store = clientStore()
  const received = []
  const webhook = experimental_createMCPEventWebhook({
    store,
    onEvent: ({ subscription, event }) => {
      received.push({ id: subscription.id, event })
    },
  })
  const challenges = []
  const handler = createTBoardHandler(async (request) => {
    challenges.push(request.clone())
    return await respond(request, webhook)
  })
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
    await withdrawConsent(db, token.userId, token.clientId)
  })
  const events = client.experimental_events
  const subscribe = async (args = {}, options = {}) =>
    await events.subscribe({
      name,
      arguments: args,
      delivery: { mode: 'webhook', url: 'https://receiver.example.test/events?endpoint=private' },
      ...options,
    })
  return { auth, challenges, events, received, store, subscribe, webhook, ...token }
}

const queueFixture = (t) => {
  const jobs = new Map()
  const send = t.mock.method(broker, 'send', (topic, payload, { idempotencyKey }) => {
    assert.equal(topic, BOARD_EVENT_TOPIC)
    assert.ok(!payload.includes('channel_name'))
    jobs.set(idempotencyKey, payload)
    return { messageId: idempotencyKey }
  })
  const receive = async (message, type) => {
    await handleBoardEvent(await observed(message, type))
    return jobs.size
  }
  const flush = async (transport, attempt = 1) => {
    await Array.fromAsync(jobs, async ([key, payload]) => {
      await dispatch(payload, attempt, transport)
      jobs.delete(key)
    })
  }
  const deliverTo = async ({ webhook, received }, attempt) => {
    await flush(webhook, attempt)
    return received.length
  }
  return { jobs, send, receive, flush, deliverTo }
}

test('a generic JSON-RPC client discovers both capability names and uses signed webhooks with a read-only grant', async (t) => {
  const { delivery, received, webhook } = signedWebhook()
  const rpc = await connectRpc(db, 'generic', ['board:read'], createTBoardHandler(webhook), protocolVersion)
  const { capabilities } = await rpc('initialize', { protocolVersion, capabilities: {}, clientInfo: { name: 'generic', version: '1' } })
  assert.deepEqual(capabilities.events, {})
  assert.deepEqual(capabilities.extensions['io.modelcontextprotocol/events'], {})
  const { events } = await rpc('events/list')
  assert.deepEqual(pluck(events, 'name'), [name, taskEvent])
  const registration = { name, arguments: { channel: 'handoffs' }, delivery }
  const { id } = await rpc('events/subscribe', registration)
  const { id: renewed } = await rpc('events/subscribe', { ...registration, ttlMs: 120_000 })
  assert.equal(renewed, id)
  const queue = queueFixture(t)
  const author = team.as('publisher')
  const root = await author.post('handoffs', { text: 'Not part of the webhook' })
  const reply = await author.reply(root.id, 'Ready')
  await queue.receive(reply)
  assert.equal(await queue.deliverTo({ webhook, received }), 1)
  assert.partialDeepStrictEqual(received[0], { id, event: { data: { message_id: reply.id, thread_id: root.id } } })
  assert.equal(received[0].event.data.text, undefined)
  await rpc('events/unsubscribe', { ...registration, delivery: { mode: delivery.mode, url: delivery.url } })
  assert.equal(await queue.receive(await author.reply(root.id, 'After cancellation')), 0)
})

test('AI SDK discovers Board events and verifies challenges, filtered deliveries, refresh and cancellation', async (t) => {
  const reader = await clientFor(t, await tokenFor('observer'))
  const { events, subscribe, received, challenges, store } = reader
  const queue = queueFixture(t)
  const { events: catalog } = await events.list()
  assert.deepEqual(pluck(catalog, 'name'), [name, taskEvent])
  const [{ delivery: modes, inputSchema, payloadSchema }] = catalog
  assert.deepEqual(modes, ['webhook'])
  assert.ok(inputSchema.properties.thread_id)
  assert.ok(payloadSchema.properties.message_id)
  assert.equal(payloadSchema.properties.text, undefined)
  const author = team.as('publisher')
  const roots = await subscribe({ channel: 'reports', roots_only: true })
  assert.ok(roots.id.startsWith('sub_'))
  assert.partialDeepStrictEqual(roots, { cursor: null, truncated: false })
  assert.equal(challenges.length, 1)
  assert.ok(challenges[0].headers.get('webhook-signature').startsWith('v1,'))
  const { rows } = await db.$client.query('SELECT * FROM mcp_event_subscription WHERE id=$1', [roots.id])
  const saved = JSON.stringify(rows[0])
  assert.ok(!saved.includes('receiver.example.test'))
  const { delivery } = await store.getById(roots.id)
  assert.ok(!saved.includes(delivery.secret))
  const root = await author.post('reports', { text: 'Confidential report' })
  await queue.receive(root)
  assert.equal(await queue.receive(root), 1)
  await queue.deliverTo(reader)
  const { createdAt } = await observed(root)
  const [{ id, event }] = received
  assert.equal(id, roots.id)
  assert.deepEqual(event.data, {
    channel_name: 'reports',
    message_id: root.id,
    is_root: true,
    change_id: event.eventId,
    thread_id: root.id,
    created_at: Date.parse(createdAt),
  })
  const first = await author.reply(root.id, 'Response')
  assert.equal(await queue.receive(first), 0)
  const thread = await subscribe({ thread_id: first.id }, { cursor: 'old', ttlMs: 1 })
  assert.equal(thread.truncated, true)
  assert.ok(Date.parse(thread.refreshBefore) >= Date.now() + 55_000)
  const proofs = challenges.length
  const { id: refreshed } = await events.refresh({ id: thread.id })
  assert.equal(refreshed, thread.id)
  assert.equal(challenges.length, proofs)
  const reply = await author.reply(root.id, 'Next')
  await queue.receive(reply)
  await queue.deliverTo(reader)
  assert.partialDeepStrictEqual(received[1], { id: thread.id, event: { data: { thread_id: root.id, message_id: reply.id } } })
  assert.notEqual(received[1].event.eventId, event.eventId)
  assert.equal(await queue.receive(await author.post('planning', { text: 'Unrelated' })), 0)
  assert.equal(await queue.receive(await author.reply(root.id, 'Revoked')), 1)
  await events.unsubscribe({ id: thread.id })
  assert.equal(await queue.deliverTo(reader), 2)
  await events.unsubscribe({ id: roots.id })
})

test('access is checked again after queuing, including a wildcard, private thread, archive and revoked grant', async (t) => {
  const author = team.as('admin')
  assert.equal(await openChannel(author, 'hidden', 'user-admin', true), 'created')
  const root = await author.post('hidden', { text: 'Confidential' })
  const guest = await clientFor(t, await tokenFor('guest'))
  const { userId, clientId, subscribe, events, received, challenges } = guest
  const queue = queueFixture(t)
  await assert.rejects(subscribe({ channel: 'hidden' }))
  await assert.rejects(subscribe({ thread_id: root.id }))
  await assert.rejects(subscribe({ thread_id: root.id, roots_only: true }))
  await assert.rejects(subscribe({ channel: 'hidden', team_id: 'team_other' }))
  assert.equal(challenges.length, 0)
  const all = await subscribe()
  assert.equal(await queue.receive(await author.reply(root.id, 'Before')), 0)
  await joinChannel(db, 'hidden', userId)
  const thread = await subscribe({ thread_id: root.id })
  await queue.receive(await author.reply(root.id, 'Allowed'))
  assert.equal(await queue.deliverTo(guest), 2)
  assert.deepEqual(new Set(pluck(received, 'id')), new Set([all.id, thread.id]))
  assert.equal(await queue.receive(await author.reply(root.id, 'After')), 2)
  await leaveChannel(db, 'hidden', userId)
  assert.equal(await queue.deliverTo(guest), 2)
  await events.unsubscribe({ id: thread.id })
  await queue.receive(await author.post('retired', { text: 'Closing' }))
  await archiveChannel(db, 'retired')
  assert.equal(await queue.deliverTo(guest), 2)
  assert.equal(await queue.receive(await author.post('retired', { text: 'Archived' })), 0)
  await queue.receive(await author.post('public', { text: 'Open' }))
  assert.equal(await queue.deliverTo(guest), 3)
  await queue.receive(await author.post('public', { text: 'Revoke now' }))
  await withdrawConsent(db, userId, clientId)
  const { rowCount } = await db.$client.query('SELECT id FROM mcp_event_subscription WHERE id=$1', [all.id])
  assert.equal(rowCount, 0)
  assert.equal(await queue.deliverTo(guest), 3)
})

test('expiring, disabling, narrowing or replacing a grant cannot resurrect a queued delivery', async (t) => {
  const client = await clientFor(t, await tokenFor('shortlived'))
  const { userId, clientId } = client
  const queue = queueFixture(t)
  const { id } = await client.subscribe({ channel: 'announcements' })
  const announce = async () => await queue.receive(await team.as('publisher').post('announcements', { text: 'Update' }))
  const undeliveredAfter = async (change, ...values) => {
    assert.equal(await announce(), 1)
    await change(db, ...values)
    assert.equal(await queue.deliverTo(client), 0)
  }
  await undeliveredAfter(suspend, userId)
  await reinstate(db, userId)
  await undeliveredAfter(setClientDisabled, clientId, true)
  await setClientDisabled(db, clientId, false)
  await undeliveredAfter(setConsentScopes, userId, [])
  assert.equal(await announce(), 0)
  await setConsentScopes(db, userId, ['board:read'])
  await undeliveredAfter(renewConsent, userId, ['board:read'])
  await expireSubscription(db, id)
  assert.equal(await announce(), 0)
})

test('a refresh reuses a recent callback proof only for the same secret and asks again after a failure or an hour', async (t) => {
  const [first, second] = [signedWebhook(), signedWebhook()]
  let owner = first
  let challenges = 0
  const handler = createTBoardHandler(async (request) => {
    challenges += 1
    return await owner.webhook(request)
  })
  const rpc = await connectRpc(db, 'prover', ['board:read'], handler, protocolVersion)
  const subscribe = async (webhook, expected) => {
    owner = webhook
    const { id } = await rpc('events/subscribe', { name, arguments: { channel: 'proofs' }, delivery: webhook.delivery })
    assert.equal(challenges, expected)
    return id
  }
  const id = await subscribe(first, 1)
  assert.equal(await subscribe(first, 1), id)
  assert.equal(await subscribe(second, 2), id)
  const queue = queueFixture(t)
  await queue.receive(await team.as('publisher').post('proofs', { text: 'Undeliverable' }))
  await assert.rejects(queue.flush(answering(503)))
  await subscribe(second, 3)
  await ageCallbackProof(db, id)
  await subscribe(second, 4)
})

const principalOf = async (token) => await getPrincipal(await authOf(token))

test('the optional Vercel Firewall check limits a person across agents, hides who it is and fails closed on a missing rule', async (t) => {
  const firewall = (answer) => t.mock.fn(() => answer)
  const token = await tokenFor('limited')
  const principal = await principalOf(token)
  const keyFor = async (owner) => {
    const check = firewall({ rateLimited: false })
    await checkChallengeLimit(owner, check)
    const [id, options] = check.mock.calls[0].arguments
    assert.equal(id, 'test-rule')
    assert.equal(options.headers.host, 'localhost:3000')
    assert.ok(!JSON.stringify(options).includes(token.userId))
    return options.rateLimitKey
  }
  process.env.BOARD_EVENTS_RATE_LIMIT_ID = 'test-rule'
  t.after(() => delete process.env.BOARD_EVENTS_RATE_LIMIT_ID)
  const key = await keyFor(principal)
  assert.ok(key)
  const second = await grantAccess(db, token.userId, 'client-limited-second', INTERNAL, ['board:read'])
  assert.equal(await keyFor(await principalOf(second)), key)
  assert.notEqual(await keyFor(await principalOf(await tokenFor('unlimited'))), key)
  await assert.rejects(checkChallengeLimit(principal, firewall({ rateLimited: true })), { code: -32_013 })
  await assert.rejects(checkChallengeLimit(principal, firewall({ rateLimited: false, error: 'not-found' })), { code: -32_013 })
})

test('a late callback or a failed challenge never activates a cancelled or unverified destination', async (t) => {
  const denied = await clientFor(t, await tokenFor('denied'), () => Response.json({ challenge: 'wrong', leak: 'sensitive' }))
  await assert.rejects(denied.subscribe(), (error) => !error.message.includes('sensitive'))
  assert.deepEqual(await agentWatches(denied.userId), [])
  const cancelled = []
  const reader = await clientFor(t, await tokenFor('cancel'), async (request, webhook) => {
    cancelled.push(await cancelWatch('user-cancel', request.headers.get('x-mcp-subscription-id')))
    return await webhook(request)
  })
  await assert.rejects(reader.subscribe())
  assert.deepEqual(cancelled, [true])
  assert.deepEqual(await agentWatches(reader.userId), [])
})

test('retries preserve event IDs, stop at 410 or 413, and never retry into a revoked grant', async (t) => {
  const client = await clientFor(t, await tokenFor('receiver'))
  const queue = queueFixture(t)
  const author = team.as('publisher')
  const { id } = await client.subscribe({ channel: 'status' })
  const release = await author.post('status', { text: 'Release' })
  queue.send.mock.mockImplementationOnce(async () => await Promise.reject(new Error('broker unavailable')))
  await assert.rejects(queue.receive(release), /broker unavailable/u)
  await queue.receive(release)
  const ids = []
  const recorded = (answer) => async (request) => {
    ids.push(request.headers.get('webhook-id'))
    return await answer(request)
  }
  await assert.rejects(queue.flush(recorded(answering(503))), /unavailable/u)
  assert.equal(queue.jobs.size, 1)
  await queue.flush(recorded(client.webhook), 2)
  assert.equal(ids[0], ids[1])
  assert.equal(client.received.length, 1)
  await Array.fromAsync([410, 413], async (status) => {
    await queue.receive(await author.post('status', { text: `Permanent ${status}` }))
    await queue.flush(answering(status))
    assert.equal(queue.jobs.size, 0)
  })
  await client.events.refresh({ id })
  await queue.receive(await author.post('status', { text: 'Disconnect' }))
  await assert.rejects(queue.flush(answering(429)))
  await withdrawConsent(db, client.userId, client.clientId)
  assert.equal(await queue.deliverTo(client, 2), 1)
})

test('callbacks reject loopback, private, mapped, metadata, reserved and non-HTTPS destinations', async () => {
  const v4 = ['169.254.169.254', '10.0.0.7', '100.64.1.1', '192.168.3.4', '198.18.0.1', '8.8.8.8']
  const v6 = ['::1', '::', '::ffff:127.0.0.1', 'fc01::1', 'fe80::a', '2001:db8::1', '2606:4700:4700::1111']
  const accepted = [...v4, ...v6].filter((address) => publicAddress(address))
  assert.deepEqual(accepted, ['8.8.8.8', '2606:4700:4700::1111'])
  const urls = ['https://[::1]', 'https://localhost', 'https://metadata.internal', 'https://2130706433', 'http://example.test/']
  await Array.fromAsync(urls, async (url) => {
    await assert.rejects(postPublic(new Request(url)), /Invalid callback/u, url)
  })
})

test('subscription settings belong to their authorizer and hide channels lost after activation', async (t) => {
  const owner = await clientFor(t, await tokenFor('watchowner'))
  const { userId } = owner
  const outsider = await createMember(db, 'outsider')
  const { id } = await owner.subscribe({ channel: 'private-later' })
  const queue = queueFixture(t)
  await queue.receive(await team.as('admin').post('private-later', { text: 'Closing' }))
  const [watch] = await agentWatches(userId)
  assert.equal(watch.target, '#private-later')
  assert.deepEqual(await agentWatches(outsider), [])
  assert.equal(await cancelWatch(outsider, id), false)
  await archiveChannel(db, 'private-later')
  const watches = await agentWatches(userId)
  assert.partialDeepStrictEqual(watches[0], { href: null, state: 'In pausa' })
  assert.doesNotMatch(JSON.stringify(watches), /private-later|receiver\.example\.test/u)
  assert.equal(await cancelWatch(userId, id), true)
  assert.equal(await queue.deliverTo(owner), 0)
  assert.deepEqual(await agentWatches(userId), [])
})

test('posts outside every subscription and events older than it never reach the queue', async (t) => {
  const { subscribe } = await clientFor(t, await tokenFor('filters'))
  const author = team.as('admin')
  const queue = queueFixture(t)
  const message = await author.post('updates', { text: 'Root' })
  assert.equal(await queue.receive(message), 0)
  await subscribe({ channel: 'updates', roots_only: true })
  assert.equal(await queue.receive(await author.reply(message.id, 'Follow-up')), 0)
  assert.equal(await queue.receive(await author.post('elsewhere', { text: 'Different' })), 0)
  const earlier = await observed(message)
  await handleBoardEvent({ ...earlier, createdAt: new Date(1).toISOString() })
  assert.equal(queue.jobs.size, 0)
})

test('a dependent task wakes a ready-only MCP client with the Board result available in the same thread', async (t) => {
  const reviewer = await clientFor(t, await tokenFor('reviewer'))
  const { subscribe, received, events, userId } = reviewer
  const author = team.as('publisher')
  const queue = queueFixture(t)
  const { events: catalog } = await events.list()
  const { inputSchema, payloadSchema } = catalog.find((entry) => entry.name === taskEvent)
  assert.ok(inputSchema.properties.state)
  assert.ok(!inputSchema.properties.roots_only)
  assert.ok(!payloadSchema.properties.result)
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
  await queue.receive(second, 'task.created')
  assert.equal(await queue.receive(second), 0)
  const claim = await author.tasks.claim(first.id)
  await claim.complete('Secret predecessor result')
  assert.equal(await queue.receive(first, 'task.completed'), 0)
  await queue.receive(second, 'task.ready')
  assert.equal(await queue.receive(second, 'task.ready'), 2)
  assert.equal(await queue.deliverTo(reviewer), 2)
  assert.deepEqual(new Set(pluck(received, 'id')), new Set([thread.id, ready.id]))
  const { createdAt } = await observed(second, 'task.ready')
  const [{ event }, { event: copy }] = received
  assert.deepEqual(copy, event)
  assert.equal(event.name, taskEvent)
  assert.deepEqual(event.data, {
    change_id: event.eventId,
    channel_name: 'editorial',
    created_at: Date.parse(createdAt),
    kind: 'task.ready',
    message_id: second.id,
    state: 'ready',
    thread_id: second.id,
  })
  assert.ok(!JSON.stringify(event).includes('Secret'))
  const { task: finished } = await rootOf(first.id)
  assert.equal(finished.result, 'Secret predecessor result')
  const held = await author.tasks.claim(second.id)
  await queue.receive(second, 'task.claimed')
  assert.equal(await queue.deliverTo(reviewer), 3)
  assert.partialDeepStrictEqual(received[2], { id: thread.id, event: { data: { state: 'claimed' } } })
  await held.complete('Done')
  await queue.receive(second, 'task.completed')
  assert.equal(await queue.deliverTo(reviewer), 4)
  assert.equal(received[3].event.data.kind, 'task.completed')
})

test('queued task changes cannot outlive private membership, their workspace or cancellation', async (t) => {
  const client = await clientFor(t, await tokenFor('inspector'))
  const { subscribe, userId, received, challenges } = client
  const admin = team.as('admin')
  const channel = 'restricted-queue'
  assert.equal(await openChannel(admin, channel, 'user-admin', true), 'created')
  const queue = queueFixture(t)
  const options = { name: taskEvent }
  await assert.rejects(subscribe({ channel }, options))
  assert.equal(challenges.length, 0)
  await joinChannel(db, channel, userId)
  const specific = await subscribe({ channel }, options)
  await subscribe({}, options)
  const { task } = await admin.tasks.create(channel, { text: 'Draft' })
  assert.equal(await queue.receive(task, 'task.created'), 2)
  try {
    process.env.VERCEL_ENV = 'preview'
    process.env.VERCEL_GIT_COMMIT_REF = 'unrelated'
    assert.deepEqual(await agentWatches(userId), [])
    assert.equal(await cancelWatch(userId, specific.id), false)
    assert.equal(await queue.deliverTo(client), 0)
  } finally {
    delete process.env.VERCEL_ENV
    delete process.env.VERCEL_GIT_COMMIT_REF
  }
  assert.equal(await queue.receive(task, 'task.created'), 2)
  await leaveChannel(db, channel, userId)
  assert.equal(await queue.deliverTo(client), 0)
  const { task: hidden } = await admin.tasks.create(channel, { text: 'Hidden' })
  assert.equal(await queue.receive(hidden, 'task.created'), 0)
  await joinChannel(db, channel, userId)
  await admin.tasks.claim(task.id)
  await queue.receive(task, 'task.claimed')
  assert.equal(await cancelWatch(userId, specific.id), true)
  assert.equal(await queue.deliverTo(client), 1)
  assert.notEqual(received[0].id, specific.id)
})

test('a wildcard watches exactly one customer and stops at pause or revocation before webhook delivery', async (t) => {
  const a = await createPilot(db, 'Aurora', 'giorgio', 'elena')
  const b = await createPilot(db, 'Boreale', 'roberto', 'alice')
  const { token } = await connectIn(db, a.space, a.customer, 'osservatore', ['board:read'])
  const watcher = await clientFor(t, token)
  const internal = await clientFor(t, await tokenFor('staff'))
  await assert.rejects(watcher.subscribe({ channel: 'generale' }))
  await assert.rejects(watcher.subscribe({ channel: b.path }))
  await assert.rejects(internal.subscribe({ channel: a.path }))
  await watcher.subscribe()
  await internal.subscribe()
  const queue = queueFixture(t)
  const author = team.as('giorgio')
  const draft = { text: 'Draft for selected recipient' }
  const publish = async (channel) => await queue.receive(await author.post(channel, draft))
  const other = await author.post(b.path, draft)
  assert.equal(await queue.receive(other), 0)
  await assert.rejects(watcher.subscribe({ thread_id: other.id }))
  assert.equal(await publish('generale'), 1)
  assert.equal(await queue.deliverTo(internal), 1)
  assert.equal(await publish(a.path), 1)
  assert.equal(await queue.deliverTo(watcher), 1)
  assert.equal(await publish(a.path), 1)
  await changeStatus(a.studio.userId, a.path, 'paused')
  assert.equal(await queue.deliverTo(watcher), 1)
  assert.equal(await publish(a.path), 0)
  await changeStatus(a.studio.userId, a.path, 'active')
  assert.equal(await publish(a.path), 1)
  await setConnection(a.studio.userId, a.path, a.customer.userId, token.clientId, false)
  assert.equal(await queue.deliverTo(watcher), 1)
  assert.equal(await publish(a.path), 0)
  assert.equal(internal.received.length, 1)
})
