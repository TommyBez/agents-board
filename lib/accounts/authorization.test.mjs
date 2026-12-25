import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { testDatabase } from '../testing/database.mjs'
import { isolateProcess } from '../testing/environment.mjs'

isolateProcess({ origin: 'https://board.example.test' })
await testDatabase()
const { auth } = await import('../auth.ts')
const { readAuthorization } = await import('./authorization.ts')
const { pool } = await import('../db/index.ts')
after(async () => {
  await pool.end()
})

const call = async (path, init) => await auth.handler(new Request(`https://board.example.test/api/auth${path}`, init))

const signedQuery = async () => {
  const registration = await call('/oauth2/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      redirect_uris: ['https://client.example.test/callback'],
      token_endpoint_auth_method: 'none',
      client_name: 'Test',
    }),
  })
  const { client_id } = await registration.json()
  const resource = 'https://board.example.test/api/mcp'
  const request = new URLSearchParams([
    ['client_id', client_id],
    ['response_type', 'code'],
    ['redirect_uri', 'https://client.example.test/callback'],
    ['scope', 'board:read'],
    ['code_challenge', 'a'.repeat(43)],
    ['code_challenge_method', 'S256'],
    ['resource', resource],
    ['resource', resource],
    ['prompt', 'login'],
  ])
  const redirect = await call(`/oauth2/authorize?${request}`)
  const location = new URL(redirect.headers.get('location'), 'https://board.example.test')
  assert.equal(location.pathname, '/sign-in')
  return location.searchParams
}

const pageOf = (query) => {
  const page = {}
  for (const [key, value] of new URLSearchParams(query)) {
    page[key] = key in page ? [page[key], value].flat() : value
  }
  return page
}

test('a signed page query is valid with repeated values', async () => {
  const asPage = await readAuthorization(pageOf(await signedQuery()))
  assert.equal(asPage.state, 'valid')
  assert.equal(new URLSearchParams(asPage.query).getAll('resource').length, 2)
})

test('a tampered or extended query is invalid; one without a signature is absent', async () => {
  const query = await signedQuery()
  const { state: tampered } = await readAuthorization(pageOf(query.toString().replace('board%3Aread', 'board%3Awrite')))
  assert.equal(tampered, 'invalid')
  const { state: extended } = await readAuthorization(pageOf(`${query}&scope=board%3Awrite`))
  assert.equal(extended, 'invalid')
  assert.deepEqual(await readAuthorization({ client_id: 'client', scope: 'board:read' }), { state: 'absent', query: null, target: null })
})
