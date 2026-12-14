import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, test } from 'node:test'
import { testDatabase } from '../testing/database.mjs'

process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('hex')
process.env.BETTER_AUTH_URL = 'https://board.example.test'
process.env.ADMIN_EMAIL = 'admin@example.test'
process.env.NODE_ENV = 'test'

const { skip } = await testDatabase()
const app = skip ? null : await import('../auth.ts')
after(async () => app && (await import('../db/index.ts')).pool.end())
const readAuthorization = (page) => app.readAuthorization(page)

async function signedQuery() {
  const call = (path, init) => app.auth.handler(new Request(`https://board.example.test/api/auth${path}`, init))
  const registration = await call('/oauth2/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ redirect_uris: ['https://client.example.test/callback'], token_endpoint_auth_method: 'none', client_name: 'Test' }),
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

test('a signed page query is valid with repeated values, as page params and after a verification error', { skip }, async () => {
  const query = await signedQuery()
  const page = {}
  for (const [key, value] of query) page[key] = key in page ? [page[key], value].flat() : value
  const asPage = await readAuthorization(page)
  assert.equal(asPage.state, 'valid')
  assert.equal(new URLSearchParams(asPage.query).getAll('resource').length, 2)
  assert.equal((await readAuthorization(`${query}&error=TOKEN_EXPIRED`)).state, 'valid')
})

test('a tampered or extended query is invalid; one without a signature is absent', { skip }, async () => {
  const query = await signedQuery()
  assert.equal((await readAuthorization(query.toString().replace('board%3Aread', 'board%3Awrite'))).state, 'invalid')
  assert.equal((await readAuthorization(`${query}&scope=board%3Awrite`)).state, 'invalid')
  assert.deepEqual(await readAuthorization('client_id=client&scope=board%3Aread'), { state: 'absent', query: null })
})
