import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { captureMail } from '../../lib/testing/sign-in.mjs'
import { createPilot } from '../../lib/testing/spaces.mjs'
import { testWorkspace } from '../../lib/testing/workspace.mjs'

const { VERCEL_CLI_VERSION, VERCEL_QUEUE_BASE_URL, VERCEL_QUEUE_TOKEN, PORT, TBOARD_QUEUE_TEST } = process.env
const loopback = (url) => url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
assert.ok(
  TBOARD_QUEUE_TEST && VERCEL_CLI_VERSION && VERCEL_QUEUE_TOKEN && PORT && loopback(new URL(VERCEL_QUEUE_BASE_URL)),
  'Use pnpm test:queues with Vercel CLI local queue support.',
)
const { db } = await testWorkspace()
assert.ok(db)
Object.assign(process.env, { VERCEL_CLI_VERSION, VERCEL_QUEUE_BASE_URL, VERCEL_QUEUE_TOKEN, NODE_ENV: 'development' })

test('local Vercel Queues delivers two callbacks and Emulate receives one private reminder', { timeout: 35000 }, async (t) => {
  const localFetch = globalThis.fetch
  t.mock.method(globalThis, 'fetch', (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input)
    assert.ok(loopback(url), 'Only loopback requests are allowed in this test')
    return localFetch(input, { ...options, redirect: 'error' })
  })
  const mail = await captureMail(t)
  const { customer, studio, space, path } = await createPilot(db)
  const { humanActor } = await import('../../lib/spaces/actor.ts')
  const { postToSpace } = await import('../../lib/spaces/work.ts')
  const { remindersAvailable } = await import('../../lib/spaces/reminders.ts')
  const { eventQueue } = await import('../../lib/mcp/events/queue.ts')
  const { POST } = await import('../../app/api/queues/space-reminder/route.ts')
  assert.ok(remindersAvailable())

  const callbacks = []
  const completed = Promise.withResolvers()
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1:' + PORT)
      if (req.method !== 'POST' || url.pathname !== '/api/queues/space-reminder') {
        res.writeHead(404).end()
        return
      }
      const response = await POST(new Request(url, { method: 'POST', headers: req.headers, body: req, duplex: 'half' }))
      res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()))
      callbacks.push(response.status)
      if (callbacks.length === 2) completed.resolve()
    } catch (error) {
      res.writeHead(500).end()
      completed.reject(error)
    }
  })
  server.listen(Number(PORT), '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const actor = await humanActor(customer, path)
  await db.query('update member set reminders=true where "organizationId"=$1 and "userId"=$2', [space.id, studio.userId])
  const scheduled = Promise.withResolvers()
  const publish = eventQueue.send.bind(eventQueue)
  const send = t.mock.method(eventQueue, 'send', async (...args) => {
    try {
      const result = await publish(...args)
      scheduled.resolve(result)
      return result
    } catch (error) {
      scheduled.reject(error)
      throw error
    }
  })
  const thread = await postToSpace(actor, {
    key: 'manual-review',
    type: 'assign',
    text: 'Fittizio, non divulgare',
    to: studio.handle,
    expected: 'Correzioni private',
    files: [],
  })
  assert.ok((await scheduled.promise).messageId)
  assert.equal(send.mock.callCount(), 1)
  const [topic, payload, options] = send.mock.calls[0].arguments
  assert.equal(topic, 't-board-space-reminder')
  assert.equal(options.delaySeconds, 86400)
  assert.equal(options.retentionSeconds, 259200)
  assert.equal(await mail.count(), 0)
  await db.query(`update space_reminder set "createdAt"=now()-interval '25 hours'`)
  for (let i = 0; i < 2; i++) await publish(topic, payload, { retentionSeconds: 180, delaySeconds: 1, idempotencyKey: randomUUID() })
  await completed.promise
  assert.deepEqual(callbacks, [200, 200])
  const email = await mail.receive(studio.handle + '@example.test')
  assert.ok(email.text.includes(thread))
  assert.doesNotMatch(email.text + email.html, /Fittizio|Correzioni private/)
  assert.equal(await mail.count(), 1)
})
