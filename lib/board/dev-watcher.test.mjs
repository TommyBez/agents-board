import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createMember, testWorkspace } from '../testing/workspace.mjs'
import { boardWatchers } from './watch.ts'

const seen = []
const watcher = boardWatchers.bacheca
const { db, team, skip } = await testWorkspace({
  sharedBoard: true,
  watch: {
    bacheca: {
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

async function eventually(check) {
  const end = Date.now() + 20_000
  while (!(await check())) {
    if (Date.now() >= end) assert.fail('Timed out waiting for Eve delivery')
    await delay(15)
  }
}

before(async () => {
  if (skip) return
  await createMember(db, admin.handle)
  process.env.EVE_DEV = '1'
  process.env.PORT = '3419'
  // Vercel CLI also sets VERCEL=1. Local dispatches must stay on loopback.
  process.env.VERCEL = '1'
  process.env.VERCEL_ENV = 'development'
  process.env.VERCEL_URL = 'unused.example.test'
  // Execute the real local Eve channel, authentication, dispatch lock, claim
  // and turn observer. Only the model-facing send is replaced by a receipt.
  const channel = (await import('../../agent/channels/bacheca.ts')).default
  const boardFetch = globalThis.fetch
  const route = channel.routes[0]
  const ctx = {
    to: (_channel, target) => ({
      async send(text, options) {
        sent.push({ target, text, options })
        return { result: async () => ({ status: 'completed' }) }
      },
    }),
    waitUntil: (promise) => background.push(promise),
  }
  receive = (request) => route.handler(request, ctx)
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init)
    if (req.url !== `http://localhost:3419${route.path}`) return boardFetch(input, init)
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
  if (skip) return
  await Promise.allSettled(background)
  const { database } = await import('../../agent/lib/db.ts')
  await (await database())?.end()
  for (const key of ['EVE_DEV', 'PORT', 'VERCEL', 'VERCEL_ENV', 'VERCEL_URL']) delete process.env[key]
})

async function observed(message, type = 'message.posted') {
  const match = () => seen.find((event) => event.type === type && event.message?.id === message.id)
  await eventually(match)
  return match()
}

async function dependent(channel) {
  const board = team.as(admin.handle)
  const { task: first } = await board.tasks.create(channel, { text: 'Write the notes' })
  const { task } = await board.tasks.create(channel, {
    text: 'Check the notes',
    for: (await team.me()).principal + '+dev',
    needs: [first.id],
  })
  const claim = await board.tasks.claim(first.id)
  return { task, finish: () => claim.complete('Notes ready') }
}

test('a native dependency wake-up starts just its authorized Eve task, even with other work pending', { skip }, async () => {
  const { startDevTask } = await import('../dev-agent/dispatch.ts')
  const { pendingTaskDispatches } = await import('../dev-agent/records.ts')
  const channel = 'release'
  const other = await dependent(channel)
  const target = await dependent(channel)
  await startDevTask(admin.userId, other.task, 'assign')
  await startDevTask(admin.userId, target.task, 'assign')
  const entries = await pendingTaskDispatches(db, channel)
  assert.equal(entries.length, 2)
  const id = entries.find((item) => item.threadId === target.task.id).id
  assert.equal(sent.length, 0)
  // Raw Board completion. There is no Bacheca server action or MCP tool here.
  await target.finish()
  await eventually(() => responses.length > 0)
  await observed(target.task, 'task.ready')
  assert.equal(responses.filter((code) => code === 202).length, 1)
  assert(requests.every((request) => request.id === id))
  assert.equal(sent.length, 1)
  assert.equal(sent[0].target.thread, target.task.id)
  assert.equal(sent[0].options.idempotencyKey, `bacheca:dispatch:${id}`)
  assert.equal(sent[0].options.auth.attributes.userId, admin.userId)
  assert.equal((await team.thread(target.task.id)).message.task.state, 'claimed')
  assert.equal((await team.thread(other.task.id)).message.task.state, 'waiting')
  assert.equal((await pendingTaskDispatches(db, channel)).length, 1)
  const replay = await receive(new Request('http://localhost:3419/eve/v1/bacheca/dispatch', { method: 'POST', body: JSON.stringify({ id }) }))
  assert.equal(replay.status, 200)
  assert.equal(sent.length, 1)
})

test('authorization after the native ready event still wakes Eve exactly once', { skip }, async () => {
  const { startDevTask } = await import('../dev-agent/dispatch.ts')
  const target = await dependent('early')
  assert.equal(target.task.task.state, 'waiting')
  const count = sent.length
  await target.finish()
  const event = await observed(target.task, 'task.ready')
  assert.equal(sent.length, count)
  await startDevTask(admin.userId, target.task, 'assign')
  await eventually(() => sent.length > count)
  await watcher.run({ event })
  assert.equal(sent.length, count + 1)
  assert.equal(sent.at(-1).target.thread, target.task.id)
})

test('only an app-authorized mention or follow-up can wake Eve, including after a lost nudge', { skip }, async () => {
  const { notifyDevMessage } = await import('../dev-agent/dispatch.ts')
  const author = team.as(admin.handle)
  const count = sent.length
  const attempts = requests.length
  const root = await author.post('help', { text: '@dev check this' })
  const post = await observed(root)
  assert.equal(requests.length, attempts)
  rejectNext = true
  await notifyDevMessage(admin, root)
  await eventually(() => !rejectNext)
  await Promise.all([watcher.run({ event: post }), watcher.run({ event: post })])
  assert(requests.slice(attempts).every(({ id }) => id === requests[attempts].id))
  assert.equal(sent.length, count + 1)
  assert.equal(sent.at(-1).text, root.text)
  const outsider = await team.as('outsider').reply(root.id, '@dev do something else')
  await notifyDevMessage({ isAdmin: false, userId: 'outsider' }, outsider)
  await observed(outsider)
  assert.equal(sent.length, count + 1)
  const followup = await author.reply(root.id, 'Use the other branch')
  const event = await observed(followup)
  await notifyDevMessage(admin, followup)
  await watcher.run({ event })
  await eventually(() => sent.length > count + 1)
  assert.equal(sent.length, count + 2)
  assert.equal(sent.at(-1).text, followup.text)
  assert.equal(sent.at(-1).target.thread, root.id)
})

test('withdrawn work and archived channels cannot start an Eve turn on a dependency change', { skip }, async () => {
  const { startDevTask, withdrawDevTask } = await import('../dev-agent/dispatch.ts')
  const count = sent.length
  const withdrawn = await dependent('withdrawn')
  await startDevTask(admin.userId, withdrawn.task, 'assign')
  await withdrawDevTask(withdrawn.task.id, 'reassigned')
  await withdrawn.finish()
  await observed(withdrawn.task, 'task.ready')
  const archived = await dependent('archived')
  await startDevTask(admin.userId, archived.task, 'assign')
  await db.query('INSERT INTO archived_channel (path) VALUES ($1)', ['archived'])
  await archived.finish()
  await observed(archived.task, 'task.ready')
  assert.equal(sent.length, count)
  assert.equal((await team.thread(archived.task.id)).message.task.state, 'ready')
  const { rows } = await db.query('SELECT status, note FROM dev_agent_dispatch WHERE "threadId"=$1', [archived.task.id])
  assert.deepEqual(rows, [{ status: 'refused', note: 'channel archived' }])
})

test('Eve rechecks suspension even if the administrator already authorized a dispatch', { skip }, async () => {
  const { freshAdminFacts } = await import('../../agent/lib/facts.ts')
  const { startDevTask } = await import('../dev-agent/dispatch.ts')
  const target = await dependent('suspension')
  await startDevTask(admin.userId, target.task, 'assign')
  const count = sent.length
  await db.query('UPDATE "user" SET banned=true WHERE id=$1', [admin.userId])
  try {
    assert.equal((await freshAdminFacts()).adminUserId, null)
    const { rows } = await db.query('SELECT id FROM dev_agent_dispatch WHERE "threadId"=$1', [target.task.id])
    const response = await receive(new Request('http://localhost:3419/eve/v1/bacheca/dispatch', { method: 'POST', body: JSON.stringify(rows[0]) }))
    assert.equal(response.status, 503)
    assert.equal(sent.length, count)
  } finally {
    await db.query('UPDATE "user" SET banned=false WHERE id=$1', [admin.userId])
  }
  assert.equal((await freshAdminFacts()).adminUserId, admin.userId)
})

test('Board retries a failed Queue publish for the same change without restarting the Eve turn', { skip }, async (t) => {
  const { connectRpc } = await import('../testing/mcp.mjs')
  const { createBachecaHandler } = await import('../mcp/server.ts')
  const { dispatch } = await import('../mcp/events/dispatch.ts')
  const { eventQueue } = await import('../mcp/events/queue.ts')
  const { startDevTask } = await import('../dev-agent/dispatch.ts')
  const { Webhook } = await import('standardwebhooks')
  const { randomBytes } = await import('node:crypto')
  const target = await dependent('joint')
  await startDevTask(admin.userId, target.task, 'assign')
  const count = sent.length
  const attempts = []
  const notices = []
  const secret = 'whsec_' + randomBytes(32).toString('base64')
  const verifier = new Webhook(secret)
  const receiver = async (request) => {
    const body = verifier.verify(await request.text(), Object.fromEntries(request.headers))
    if (body.type === 'verification') return Response.json({ challenge: body.challenge })
    notices.push(body)
    return new Response(null, { status: 204 })
  }
  t.mock.method(eventQueue, 'send', async (_topic, payload, { idempotencyKey }) => {
    attempts.push({ payload, idempotencyKey })
    if (attempts.length === 1) throw new Error('test broker unavailable')
    return { messageId: 'accepted' }
  })
  Object.assign(process.env, {
    NODE_ENV: 'development',
    VERCEL_CLI_VERSION: '69.0.0',
    VERCEL_QUEUE_BASE_URL: 'http://127.0.0.1:3592',
    VERCEL_QUEUE_TOKEN: 'local-test',
  })
  t.after(() => {
    process.env.NODE_ENV = 'test'
    for (const key of ['VERCEL_CLI_VERSION', 'VERCEL_QUEUE_BASE_URL', 'VERCEL_QUEUE_TOKEN']) delete process.env[key]
  })
  const rpc = await connectRpc(db, 'supervisor', ['board:read'], createBachecaHandler(receiver))
  await rpc('events/subscribe', {
    name: 'bacheca.task.changed',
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
  assert.equal((await team.thread(target.task.id)).message.task.state, 'claimed')
})
