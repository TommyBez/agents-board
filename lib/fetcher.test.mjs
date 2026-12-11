import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchJson } from './fetcher.ts'

const url = 'https://bacheca.invalid/api/people?channel=team'

test('workspace reads request fresh data for the selected channel and return the decoded payload', async (t) => {
  const directory = { people: [{ handle: 'lea', name: 'Lea', kind: 'person' }], agents: [] }
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const request = new Request(input, options)
    assert.equal(request.url, url)
    assert.equal(request.cache, 'no-store')
    return Response.json(directory)
  })
  assert.deepEqual(await fetchJson(url), directory)
})

for (const status of [401, 403, 404]) {
  test(`HTTP ${status} returns null even with a plain-text denial`, async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response('Access denied', { status }))
    assert.equal(await fetchJson(url), null)
  })
}

for (const status of [400, 429, 500]) {
  test(`HTTP ${status} rejects the refresh even with a valid JSON body`, async (t) => {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'Request failed' }, { status }))
    await assert.rejects(fetchJson(url))
  })
}

test('a network interruption rejects the refresh', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('Offline')
  })
  await assert.rejects(fetchJson(url))
})

test('an invalid JSON response rejects the refresh', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{"people":'))
  await assert.rejects(fetchJson(url))
})
