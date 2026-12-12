import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { board } from '@vercel/board'
import { BOARD_PATH, boardWatchers, registerWatcher } from './watch.ts'

// Exercise the SDK's deployment path without making calls to a live project.
for (const name of ['BOARD_URL', 'BOARD_TOKEN', 'VERCEL_OIDC_TOKEN', 'VERCEL_TARGET_ENV', 'VERCEL_DEPLOYMENT_ID']) delete process.env[name]
Object.assign(process.env, {
  BOARD_NAME: 'test',
  VERCEL: '1',
  VERCEL_ENV: 'preview',
  VERCEL_URL: 'preview.example.test',
  VERCEL_GIT_COMMIT_REF: 'feature/example',
  VERCEL_PROJECT_ID: 'prj_example',
  VERCEL_ORG_ID: 'team_example',
})

function managedBoard(calls, forbidden = false) {
  return board({
    name: 'test',
    team: 'team_example',
    watch: boardWatchers,
    basePath: BOARD_PATH,
    async fetch(input, init) {
      const request = new Request(input, init)
      const path = new URL(request.url).pathname
      const body = await request.json().catch(() => null)
      calls.push({ path, method: request.method, body })
      if (path.endsWith('/me')) return Response.json({ actor: { principal: { type: 'project' } } })
      if (path.endsWith('/watchers')) {
        if (forbidden) return Response.json({ error: { code: 'forbidden', message: 'No access' } }, { status: 403 })
        return Response.json({ owner: 'vercel:project:prj_example:preview', path: body.path, branch: body.branch, hash: body.tag })
      }
      if (path.endsWith('/matches')) return Response.json({ matches: [] })
      throw new Error('Unexpected Board request to ' + path)
    },
  })
}

const calls = []
globalThis.team = managedBoard(calls)
after(() => { delete globalThis.team })
const { POST } = await import('../../app/api/board/wake/route.ts')
const { eventsAvailable, eventsEnabled } = await import('../mcp/events/source.ts')

test('a managed deployment registers one native watcher for the preview branch and trusts only matches pulled by the SDK', async () => {
  assert.equal(eventsEnabled(), true)
  assert.equal(await eventsAvailable(), true)
  const registrations = calls.filter((entry) => entry.method === 'PUT')
  assert.equal(registrations.length, 1)
  const [{ path, body }] = registrations
  assert.match(path, /\/boards\/test\/watchers$/)
  assert.equal(body.path, '/api/board')
  assert.equal(body.branch, 'feature/example')
  assert.deepEqual(body.watch, { bacheca: { filter: {} } })
  assert.equal(typeof body.tag, 'string')
  const response = await POST(new Request('https://preview.example.test/api/board/wake', {
    method: 'POST',
    headers: { 'x-board-watchers': body.tag },
    body: JSON.stringify({ event: { type: 'message.posted', message: { id: 'forged', text: '@dev' } } }),
  }))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ran: 0 })
  assert.equal(calls.filter((entry) => entry.path.endsWith('/matches')).length, 1)
  assert.equal(JSON.stringify(calls).includes('forged'), false)
})

test('a denied project registration cannot open subscriptions', async () => {
  const calls = []
  assert.equal(await registerWatcher(managedBoard(calls, true)), false)
  assert(calls.some(({ method }) => method === 'PUT'))
})

test('a remote BOARD_URL on a serverless deployment has no watcher route or MCP subscription capability', async () => {
  const count = calls.length
  process.env.BOARD_URL = 'https://board.example.test/api/board'
  try {
    assert.equal(eventsEnabled(), false)
    assert.equal(await eventsAvailable(), false)
    assert.equal((await POST(new Request('https://preview.example.test/api/board/wake', { method: 'POST' }))).status, 404)
    assert.equal(calls.length, count)
  } finally {
    delete process.env.BOARD_URL
  }
})

test('local MCP webhooks require the CLI broker and a development process', () => {
  process.env.VERCEL_ENV = 'development'
  process.env.NODE_ENV = 'development'
  delete process.env.VERCEL_QUEUE_TOKEN
  delete process.env.VERCEL_QUEUE_BASE_URL
  assert.equal(eventsEnabled(), false)
  process.env.VERCEL_CLI_VERSION = '69.0.0'
  process.env.VERCEL_QUEUE_BASE_URL = 'http://127.0.0.1:3592'
  assert.equal(eventsEnabled(), false)
  process.env.VERCEL_QUEUE_TOKEN = 'local-test'
  assert.equal(eventsEnabled(), true)
  process.env.NODE_ENV = 'production'
  assert.equal(eventsEnabled(), false)
})
