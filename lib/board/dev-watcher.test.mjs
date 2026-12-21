import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import { withLocalQueueBroker } from '../testing/environment.mjs'
import { archiveChannel, createMember, reinstate, suspend, testWorkspace } from '../testing/workspace.mjs'
import { boardWatchers } from './watch.ts'

const seen = []
const watcher = boardWatchers['t-board']
const { db, team } = await testWorkspace({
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
const admin = { userId: 'user-admin', handle: 'admin', isAdmin: true }
const sent = []
const requests = []
const background = []
const responses = []
let receive
let rejectNext = false

const eventually = async (check, end = Date.now() + 20_000) => {
  if (await check()) {
    return
  }
  assert.ok(Date.now() < end, 'Timed out waiting for Eve delivery')
  await delay(15)
  await eventually(check, end)
}

before(async () => {
  await createMember(db, admin.handle)
  process.env.EVE_DEV = '1'
  process.env.PORT = '3419'
  process.env.VERCEL = '1'
  process.env.VERCEL_ENV = 'development'
  process.env.VERCEL_URL = 'unused.example.test'
  const { default: channel } = await import('../../agent/channels/t-board.ts')
  const boardFetch = globalThis.fetch
  const [route] = channel.routes
  const ctx = {
    to: (_channel, target) => ({
      send(text, options) {
        sent.push({ target, text, options })
        return { result: () => ({ status: 'completed' }) }
      },
    }),
    waitUntil: (promise) => background.push(promise),
  }
  receive = async (request) => await route.handler(request, ctx)
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init)
    if (req.url !== `http://localhost:3419${route.path}`) {
      return await boardFetch(input, init)
    }
    const body = await req.clone().json()
    requests.push(body)
    if (rejectNext) {
      rejectNext = false
      return new Response(null, { status: 503 })
    }
    assert.equal(req.headers.has('authorization'), false)
    assert.equal(req.headers.has('x-vercel-trusted-oidc-idp-token'), false)
    const response = await receive(req)
    responses.push(response.status)
    return response
  }
})

after(async () => {
  await Promise.allSettled(background)
  const { database } = await import('../../agent/lib/db.ts')
  const agentDatabase = await database()
  await agentDatabase.$client.end()
  delete process.env.EVE_DEV
  delete process.env.PORT
  delete process.env.VERCEL
  delete process.env.VERCEL_ENV
  delete process.env.VERCEL_URL
})

const taskState = async (id) => {
  const { message } = await team.thread(id)
  return message.task.state
}

const authorizedAdmin = async () => {
  const { freshAdminFacts } = await import('../../agent/lib/admin.ts')
  const { adminUserId } = await freshAdminFacts()
  return adminUserId
}

const observed = async (message, type = 'message.posted') => {
  const match = () => seen.find((event) => event.type === type && event.message?.id === message.id)
  await eventually(match)
  return match()
}

const dependent = async (channel) => {
  const board = team.as(admin.handle)
  const { task: first } = await board.tasks.create(channel, { text: 'Write the notes' })
  const { principal } = await team.me()
  const { task } = await board.tasks.create(channel, {
    text: 'Check the notes',
    for: `${principal}+dev`,
    needs: [first.id],
  })
  const claim = await board.tasks.claim(first.id)
  return { task, finish: async () => await claim.complete('Notes ready') }
}

test('a native dependency wake-up starts just its authorized Eve task, even with other work pending', async () => {
  const { authorizeDevTask } = await import('../dev-agent/app.ts')
  const { deliveryKey, pendingTaskDispatches } = await import('../dev-agent/records.ts')
  const channel = 'release'
  const other = await dependent(channel)
  const target = await dependent(channel)
  await authorizeDevTask(admin.userId, other.task)
  await authorizeDevTask(admin.userId, target.task)
  const entries = await pendingTaskDispatches(db, channel)
  assert.equal(entries.length, 2)
  const { id } = entries.find((item) => item.threadId === target.task.id)
  assert.equal(sent.length, 0)
  await target.finish()
  await eventually(() => responses.length > 0)
  await observed(target.task, 'task.ready')
  assert.equal(responses.filter((code) => code === 202).length, 1)
  assert.ok(requests.every((request) => request.id === id))
  assert.equal(sent.length, 1)
  assert.equal(sent[0].target.thread, target.task.id)
  assert.equal(sent[0].options.idempotencyKey, deliveryKey({ id }))
  assert.equal(sent[0].options.auth.attributes.userId, admin.userId)
  assert.equal(await taskState(target.task.id), 'claimed')
  assert.equal(await taskState(other.task.id), 'waiting')
  const remaining = await pendingTaskDispatches(db, channel)
  assert.equal(remaining.length, 1)
  const replay = await receive(
    new Request('http://localhost:3419/eve/v1/t-board/dispatch', { method: 'POST', body: JSON.stringify({ id }) })
  )
  assert.equal(replay.status, 200)
  assert.equal(sent.length, 1)
})

test('authorization after the native ready event still wakes Eve exactly once', async () => {
  const { authorizeDevTask } = await import('../dev-agent/app.ts')
  const target = await dependent('early')
  assert.equal(target.task.task.state, 'waiting')
  const count = sent.length
  await target.finish()
  const event = await observed(target.task, 'task.ready')
  assert.equal(sent.length, count)
  await authorizeDevTask(admin.userId, target.task)
  await eventually(() => sent.length > count)
  await watcher.run({ event })
  assert.equal(sent.length, count + 1)
  assert.equal(sent.at(-1).target.thread, target.task.id)
})

test('only an app-authorized mention or follow-up can wake Eve, including after a lost nudge', async () => {
  const { devMessagePosted } = await import('../dev-agent/app.ts')
  const author = team.as(admin.handle)
  const count = sent.length
  const attempts = requests.length
  const root = await author.post('help', { text: '@dev check this' })
  const post = await observed(root)
  assert.equal(requests.length, attempts)
  rejectNext = true
  await devMessagePosted(admin, root)
  await eventually(() => !rejectNext)
  await Promise.all([watcher.run({ event: post }), watcher.run({ event: post })])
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
  assert.equal(sent.at(-1).text, followup.text)
  assert.equal(sent.at(-1).target.thread, root.id)
})

test('withdrawn work and archived channels cannot start an Eve turn on a dependency change', async () => {
  const { authorizeDevTask, withdrawDevTask } = await import('../dev-agent/app.ts')
  const { pendingTaskDispatches } = await import('../dev-agent/records.ts')
  const count = sent.length
  const withdrawn = await dependent('withdrawn')
  await authorizeDevTask(admin.userId, withdrawn.task)
  await withdrawDevTask(withdrawn.task.id, 'reassigned')
  await withdrawn.finish()
  await observed(withdrawn.task, 'task.ready')
  const archived = await dependent('archived')
  await authorizeDevTask(admin.userId, archived.task)
  await archiveChannel(db, 'archived')
  await archived.finish()
  await observed(archived.task, 'task.ready')
  assert.equal(sent.length, count)
  assert.equal(await taskState(archived.task.id), 'ready')
  assert.deepEqual(await pendingTaskDispatches(db, 'archived'), [])
})

test('Eve rechecks suspension even if the administrator already authorized a dispatch', async () => {
  const { pendingTaskDispatches } = await import('../dev-agent/records.ts')
  const { authorizeDevTask } = await import('../dev-agent/app.ts')
  const target = await dependent('suspension')
  await authorizeDevTask(admin.userId, target.task)
  const count = sent.length
  await suspend(db, admin.userId)
  try {
    assert.equal(await authorizedAdmin(), null)
    const [{ id }] = await pendingTaskDispatches(db, 'suspension')
    const response = await receive(
      new Request('http://localhost:3419/eve/v1/t-board/dispatch', { method: 'POST', body: JSON.stringify({ id }) })
    )
    assert.equal(response.status, 503)
    assert.equal(sent.length, count)
  } finally {
    await reinstate(db, admin.userId)
  }
  assert.equal(await authorizedAdmin(), admin.userId)
})

test('Board retries a failed Queue publish for the same change without restarting the Eve turn', async (t) => {
  const { connectRpc } = await import('../testing/mcp.mjs')
  const { createTBoardHandler } = await import('../mcp/server.ts')
  const { dispatch } = await import('../mcp/events/dispatch.ts')
  const { queue } = await import('../queue.ts')
  const { authorizeDevTask } = await import('../dev-agent/app.ts')
  const { Webhook } = await import('standardwebhooks')
  const { randomBytes } = await import('node:crypto')
  const target = await dependent('joint')
  await authorizeDevTask(admin.userId, target.task)
  const count = sent.length
  const attempts = []
  const notices = []
  const secret = `whsec_${randomBytes(32).toString('base64')}`
  const verifier = new Webhook(secret)
  const receiver = async (request) => {
    const body = verifier.verify(await request.text(), Object.fromEntries(request.headers))
    if (body.type === 'verification') {
      return Response.json({ challenge: body.challenge })
    }
    notices.push(body)
    return new Response(null, { status: 204 })
  }
  t.mock.method(queue, 'send', (_topic, payload, { idempotencyKey }) => {
    attempts.push({ payload, idempotencyKey })
    if (attempts.length === 1) {
      throw new Error('test broker unavailable')
    }
    return { messageId: 'accepted' }
  })
  withLocalQueueBroker(t)
  const rpc = await connectRpc(db, 'supervisor', ['board:read'], createTBoardHandler(receiver))
  await rpc('events/subscribe', {
    name: 't-board.task.changed',
    arguments: { thread_id: target.task.id, state: 'ready' },
    delivery: { mode: 'webhook', url: 'https://receiver.example.test/events', secret },
  })
  await target.finish()
  await observed(target.task, 'task.ready')
  assert.equal(attempts.length, 2)
  assert.equal(attempts[0].idempotencyKey, attempts[1].idempotencyKey)
  assert.equal(sent.length, count + 1)
  assert.equal(sent.at(-1).target.thread, target.task.id)
  await dispatch(attempts[1].payload, 1, receiver)
  assert.equal(notices.length, 1)
  assert.equal(notices[0].data.kind, 'task.ready')
  assert.equal(notices[0].data.thread_id, target.task.id)
  assert.equal(await taskState(target.task.id), 'claimed')
})
