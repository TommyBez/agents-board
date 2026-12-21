import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'

import { isolateProcess } from '../../lib/testing/environment.mjs'

let send

const unreachable = () => assert.fail('a malformed dispatch must not start a delivery')

before(async () => {
  isolateProcess()
  process.env.EVE_DEV = '1'
  const { default: channel } = await import('./t-board.ts')
  const [route] = channel.routes
  send = async (body, url = 'http://localhost:3419') =>
    await route.handler(new Request(url + route.path, { method: 'POST', body }), { to: unreachable, waitUntil: unreachable })
})

after(() => {
  delete process.env.EVE_DEV
})

test('a malformed dispatch is answered with 400 and starts nothing', async () => {
  const bodies = ['', '{', 'null', '[]', '{}', '{"id":7}', '{"id":""}', '{"id":"not-a-uuid"}', '"3f1f7a52-6a0e-4a0a-9a55-0d3f1c9b7e21"']
  const responses = await Promise.all(bodies.map(async (body) => await send(body)))
  assert.deepEqual(
    responses.map(({ status }) => status),
    bodies.map(() => 400)
  )
  assert.deepEqual(await responses[0].json(), { ok: false, status: 'invalid', reason: 'malformed dispatch' })
})

test('an unauthenticated caller is refused before its body is read', async () => {
  const { status } = await send('{', 'https://board.example.test')
  assert.equal(status, 401)
})
