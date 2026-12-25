import assert from 'node:assert/strict'
import { test } from 'node:test'

import { postAuth } from './testing/sign-in.mjs'
import { testWorkspace } from './testing/workspace.mjs'

const ORIGIN = 'https://board.example.test'
await testWorkspace({ origin: ORIGIN })
const { auth } = await import('./auth.ts')
const { readAuthorization } = await import('./session.ts')

const signedQuery = async () => {
  const registration = await postAuth('oauth2/register', {
    redirect_uris: ['https://client.example.test/callback'],
    token_endpoint_auth_method: 'none',
    client_name: 'Test',
  })
  const { client_id } = await registration.json()
  const resource = `${ORIGIN}/api/mcp`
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
  const redirect = await auth.handler(new Request(`${ORIGIN}/api/auth/oauth2/authorize?${request}`))
  const location = new URL(redirect.headers.get('location'), ORIGIN)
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
  const invalid = { state: 'invalid', query: null, target: null }
  assert.deepEqual(await readAuthorization(pageOf(query.toString().replace('board%3Aread', 'board%3Awrite'))), invalid)
  assert.deepEqual(await readAuthorization(pageOf(`${query}&scope=board%3Awrite`)), invalid)
  assert.deepEqual(await readAuthorization({ client_id: 'client', scope: 'board:read' }), { state: 'absent', query: null, target: null })
})
