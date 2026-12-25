import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'

import { isLoopback } from '../../lib/testing/environment.mjs'
import { captureMail } from '../../lib/testing/sign-in.mjs'
import { createPilot } from '../../lib/testing/spaces.mjs'
import { makeRemindersDue } from '../../lib/testing/time.mjs'
import { testWorkspace } from '../../lib/testing/workspace.mjs'

const { VERCEL_CLI_VERSION, VERCEL_QUEUE_BASE_URL, VERCEL_QUEUE_TOKEN, PORT, TBOARD_QUEUE_TEST } = process.env
const loopback = (url) => url.protocol === 'http:' && isLoopback(url.hostname)
assert.ok(
  TBOARD_QUEUE_TEST && VERCEL_CLI_VERSION && VERCEL_QUEUE_TOKEN && PORT && loopback(new URL(VERCEL_QUEUE_BASE_URL)),
  'Use pnpm test:queues with Vercel CLI local queue support.'
)
const { db } = await testWorkspace()
Object.assign(process.env, { VERCEL_CLI_VERSION, VERCEL_QUEUE_BASE_URL, VERCEL_QUEUE_TOKEN, NODE_ENV: 'development' })

test('local Vercel Queues delivers two callbacks and Emulate receives one private reminder', { timeout: 35_000 }, async (t) => {
  const localFetch = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input)
    assert.ok(loopback(url), 'Only loopback requests are allowed in this test')
    return await localFetch(input, { ...options, redirect: 'error' })
  })
  const mail = await captureMail(t)
  const { customer, studio, path } = await createPilot(db)
  const { humanActor } = await import('../../lib/spaces/actor.ts')
  const { assignRequest, setPreferences } = await import('../../lib/spaces/work.ts')
  const { remindersAvailable } = await import('../../lib/spaces/reminders.ts')
  const { queue, SPACE_REMINDER_TOPIC } = await import('../../lib/queue.ts')
  const { POST } = await import('../../app/api/queues/space-reminder/route.ts')
  assert.ok(remindersAvailable())

  const callbacks = []
  const completed = Promise.withResolvers()
  const answer = async (req, res) => {
    try {
      const url = new URL(req.url, `http://127.0.0.1:${PORT}`)
      if (req.method !== 'POST' || url.pathname !== '/api/queues/space-reminder') {
        res.writeHead(404).end()
        return
      }
      const response = await POST(new Request(url, { method: 'POST', headers: req.headers, body: req, duplex: 'half' }))
      res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()))
      callbacks.push(response.status)
      if (callbacks.length === 2) {
        completed.resolve()
      }
    } catch (error) {
      res.writeHead(500).end()
      completed.reject(error)
    }
  }
  const server = createServer((req, res) => {
    void answer(req, res)
  })
  server.listen(Number(PORT), '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const actor = await humanActor(customer, path)
  await setPreferences(await humanActor(studio, path), { reminders: true })
  const scheduled = Promise.withResolvers()
  const publish = queue.send.bind(queue)
  const send = t.mock.method(queue, 'send', async (...args) => {
    try {
      const result = await publish(...args)
      scheduled.resolve(result)
      return result
    } catch (error) {
      scheduled.reject(error)
      throw error
    }
  })
  const thread = await assignRequest(actor, {
    clientId: 'manual-review',
    text: 'Fittizio, non divulgare',
    to: studio.handle,
    expected: 'Correzioni private',
    project: '',
    due: '',
    files: [],
  })
  const { messageId } = await scheduled.promise
  assert.ok(messageId)
  assert.equal(send.mock.callCount(), 1)
  const [topic, payload, options] = send.mock.calls[0].arguments
  assert.equal(topic, SPACE_REMINDER_TOPIC)
  assert.ok(options.retentionSeconds > options.delaySeconds)
  assert.equal(await mail.count(), 0)
  await makeRemindersDue(db)
  await Array.fromAsync(
    { length: 2 },
    async () => await publish(topic, payload, { retentionSeconds: 180, delaySeconds: 1, idempotencyKey: randomUUID() })
  )
  await completed.promise
  assert.deepEqual(callbacks, [200, 200])
  const email = await mail.receive(`${studio.handle}@example.test`)
  assert.ok(email.text.includes(thread))
  assert.doesNotMatch(email.text + email.html, /Fittizio|Correzioni private/u)
  assert.equal(await mail.count(), 1)
})
