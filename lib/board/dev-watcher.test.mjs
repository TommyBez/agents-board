import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { withLocalQueueBroker } from '../testing/environment.mjs'
import { boardEvents, signedWebhook } from '../testing/events.mjs'
import { eventually } from '../testing/eventually.mjs'
import { connectRpc } from '../testing/mcp.mjs'
import { archiveChannel, createMember, reinstate, suspend, testWorkspace } from '../testing/workspace.mjs'
import { boardWatchers } from './watch.ts'

const { seen, observed } = boardEvents()
const watcher = boardWatchers['t-board']
const { db, team, stateOf } = await testWorkspace({
  channels: ['release', 'help', 'early', 'withdrawn', 'archived', 'suspension', 'joint'],
  sharedBoard: true,
  watch: {
    't-board': {
      ...watcher,
      async run(ctx) {
        await watcher.run(ctx)
        seen.push(ctx.event)
      },
    },
  },
})
Object.assign(process.env, {
  EVE_DEV: '1',
  PORT: '3419',
  VERCEL: '1',
  VERCEL_ENV: 'development',
  VERCEL_URL: 'unused.example.test',
})
const admin = { userId: await createMember(db, 'admin'), handle: 'admin', isAdmin: true }
const { default: channel } = await import('../../agent/channels/t-board.ts')
const { freshAdminFacts } = await import('../../agent/lib/admin.ts')
const { database } = await import('../../agent/lib/db.ts')
const { authorizeDevTask, devMessagePosted } = await import('../dev-agent/app.ts')
const { deliveryKey, pendingTaskDispatches, withdrawTaskDispatches } = await import('../dev-agent/records.ts')
const { dispatch } = await import('../mcp/events/dispatch.ts')
const { createTBoardHandler } = await import('../mcp/server.ts')
const { queue } = await import('../queue.ts')

const DISPATCH_URL = 'http://localhost:3419/eve/v1/t-board/dispatch'
const sent = []
const requests = []
const responses = []
let rejectNext = false

const receive = async (request) =>
  await channel.routes[0].handler(request, {
    to: (_channel, target) => ({ send: (text, options) => sent.push({ target, text, options }) }),
  })
const nudge = async (id) => await receive(new Request(DISPATCH_URL, { method: 'POST', body: JSON.stringify({ id }) }))
const boardFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  if (request.url !== DISPATCH_URL) {
    return await boardFetch(input, init)
  }
  requests.push(await request.clone().json())
  if (rejectNext) {
    rejectNext = false
    return new Response(null, { status: 503 })
  }
  assert.equal(request.headers.has('authorization'), false)
  assert.equal(request.headers.has('x-vercel-trusted-oidc-idp-token'), false)
  const response = await receive(request)
  responses.push(response.status)
  return response
}

after(async () => {
  const agentDatabase = await database()
  await agentDatabase.$client.end()
})

const dependent = async (path) => {
  const board = team.as(admin.handle)
  const { task: first } = await board.tasks.create(path, { text: 'Write the notes' })
  const { principal } = await team.me()
  const { task } = await board.tasks.create(path, { text: 'Check the notes', for: `${principal}+dev`, needs: [first.id] })
  const claim = await board.tasks.claim(first.id)
  const finish = async () => {
    await claim.complete('Notes ready')
    return await observed(task, 'task.ready')
  }
  return { task, finish }
}

const authorized = async (path) => {
  const target = await dependent(path)
  await authorizeDevTask(admin.userId, target.task)
  return target
}

test('a native dependency wake-up starts just its authorized Eve task, even with other work pending', async () => {
  const other = await authorized('release')
  const { task, finish } = await authorized('release')
  const entries = await pendingTaskDispatches(db, 'release')
  assert.equal(entries.length, 2)
  const { id } = entries.find((item) => item.threadId === task.id)
  assert.equal(sent.length, 0)
  await finish()
  assert.equal(responses.filter((code) => code === 202).length, 1)
  assert.ok(requests.every((request) => request.id === id))
  assert.equal(sent.length, 1)
  assert.partialDeepStrictEqual(sent[0], {
    target: { thread: task.id },
    options: { idempotencyKey: deliveryKey({ id }), auth: { attributes: { userId: admin.userId } } },
  })
  assert.equal(await stateOf(task.id), 'claimed')
  assert.equal(await stateOf(other.task.id), 'waiting')
  const remaining = await pendingTaskDispatches(db, 'release')
  assert.equal(remaining.length, 1)
  const replay = await nudge(id)
  assert.equal(replay.status, 200)
  assert.equal(sent.length, 1)
})

test('authorization after the native ready event still wakes Eve exactly once', async () => {
  const { task, finish } = await dependent('early')
  assert.equal(task.task.state, 'waiting')
  const count = sent.length
  const event = await finish()
  assert.equal(sent.length, count)
  await authorizeDevTask(admin.userId, task)
  await eventually(() => sent.length > count)
  await watcher.run({ event })
  assert.equal(sent.length, count + 1)
  assert.equal(sent.at(-1).target.thread, task.id)
})

test('only an app-authorized mention or follow-up can wake Eve, including after a lost nudge', async () => {
  const author = team.as(admin.handle)
  const count = sent.length
  const attempts = requests.length
  const root = await author.post('help', { text: '@dev check this' })
  const mention = { event: await observed(root) }
  assert.equal(requests.length, attempts)
  rejectNext = true
  await devMessagePosted(admin, root)
  await eventually(() => !rejectNext)
  await Promise.all([watcher.run(mention), watcher.run(mention)])
  assert.ok(requests.slice(attempts).every(({ id }) => id === requests[attempts].id))
  assert.equal(sent.length, count + 1)
  assert.equal(sent.at(-1).text, root.text)
  const outsider = await team.as('outsider').reply(root.id, '@dev do something else')
  await devMessagePosted({ isAdmin: false, userId: 'outsider' }, outsider)
  await observed(outsider)
  assert.equal(sent.length, count + 1)
  const followup = await author.reply(root.id, 'Use the other branch')
  const event = await observed(followup)
  await devMessagePosted(admin, followup)
  await watcher.run({ event })
  await eventually(() => sent.length > count + 1)
  assert.equal(sent.length, count + 2)
  assert.partialDeepStrictEqual(sent.at(-1), { text: followup.text, target: { thread: root.id } })
})

test('withdrawn work and archived channels cannot start an Eve turn on a dependency change', async () => {
  const count = sent.length
  const withdrawn = await authorized('withdrawn')
  await withdrawTaskDispatches(db, withdrawn.task.id, 'reassigned')
  await withdrawn.finish()
  const archived = await authorized('archived')
  await archiveChannel(db, 'archived')
  await archived.finish()
  assert.equal(sent.length, count)
  assert.equal(await stateOf(archived.task.id), 'ready')
  assert.deepEqual(await pendingTaskDispatches(db, 'archived'), [])
})

test('Eve rechecks suspension even if the administrator already authorized a dispatch', async () => {
  await authorized('suspension')
  const count = sent.length
  await suspend(db, admin.userId)
  try {
    assert.equal(await freshAdminFacts(), null)
    const [{ id }] = await pendingTaskDispatches(db, 'suspension')
    const response = await nudge(id)
    assert.equal(response.status, 503)
    assert.equal(sent.length, count)
  } finally {
    await reinstate(db, admin.userId)
  }
  assert.partialDeepStrictEqual(await freshAdminFacts(), { adminUserId: admin.userId })
})

test('Board retries a failed Queue publish for the same change without restarting the Eve turn', async (t) => {
  const { task, finish } = await authorized('joint')
  const count = sent.length
  const attempts = []
  t.mock.method(queue, 'send', (_topic, payload, { idempotencyKey }) => {
    attempts.push({ payload, idempotencyKey })
    if (attempts.length === 1) {
      throw new Error('test broker unavailable')
    }
    return { messageId: 'accepted' }
  })
  withLocalQueueBroker(t)
  const { delivery, received, webhook } = signedWebhook()
  const rpc = await connectRpc(db, 'supervisor', ['board:read'], createTBoardHandler(webhook))
  await rpc('events/subscribe', { name: 't-board.task.changed', arguments: { thread_id: task.id, state: 'ready' }, delivery })
  await finish()
  assert.equal(attempts.length, 2)
  assert.equal(attempts[0].idempotencyKey, attempts[1].idempotencyKey)
  assert.equal(sent.length, count + 1)
  assert.equal(sent.at(-1).target.thread, task.id)
  await dispatch(attempts[1].payload, { deliveryCount: 1 }, webhook)
  assert.equal(received.length, 1)
  assert.partialDeepStrictEqual(received[0].event.data, { kind: 'task.ready', thread_id: task.id })
  assert.equal(await stateOf(task.id), 'claimed')
})
