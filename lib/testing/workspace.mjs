import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, mock } from 'node:test'
import { testDatabase } from './database.mjs'

export async function testWorkspace({ sharedBoard = false, watch, channels = [] } = {}) {
  const { db, skip } = await testDatabase()
  if (skip) return { skip }
  const { registerInternalChannels } = await import('../channels/visibility.ts')
  await registerInternalChannels(db, channels)
  const cwd = process.cwd()
  const dir = await mkdtemp(join(tmpdir(), 't-board-test-'))
  process.chdir(dir)
  for (const name of [
    'BOARD_URL',
    'BOARD_TOKEN',
    'BOARD_NAME',
    'BOARD_PROFILE',
    'BOARD_EVENTS_RATE_LIMIT_ID',
    'VERIFICATION_IP_RATE_LIMIT_ID',
    'VERIFICATION_EMAIL_RATE_LIMIT_ID',
    'INVITE_REQUEST_RATE_LIMIT_ID',
    'ADMIN_ACCESS_RATE_LIMIT_ID',
    'VERCEL',
    'VERCEL_URL',
    'VERCEL_OIDC_TOKEN',
    'VERCEL_ORG_ID',
    'VERCEL_PROJECT_ID',
    'VERCEL_DEPLOYMENT_ID',
    'VERCEL_ENV',
    'VERCEL_TARGET_ENV',
    'VERCEL_GIT_COMMIT_REF',
    'VERCEL_QUEUE_BASE_URL',
    'VERCEL_QUEUE_TOKEN',
    'VERCEL_CLI_VERSION',
    'RESEND_API_KEY',
    'MCP_RESOURCE_URL',
  ]) {
    delete process.env[name]
  }
  process.env.NODE_ENV = 'test'
  process.env.BETTER_AUTH_URL = 'http://localhost:3000'
  process.env.ADMIN_EMAIL = 'admin@example.test'
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('hex')

  if (sharedBoard) await sharedBoardForTest(watch)
  const { pool } = await import('../db/index.ts')
  after(async () => {
    await pool.end()
    process.chdir(cwd)
    await rm(dir, { recursive: true, force: true })
  })
  const { team } = await import('../board.ts')
  return { db, team, skip }
}

async function sharedBoardForTest(watch) {
  const { board } = await import('@vercel/board')
  const { local } = await import('@vercel/board/backend-local')
  const backend = local({ memory: true })
  const url = 'http://127.0.0.1:4141/api/board'
  const server = board({
    url,
    backend,
    watch,
    authenticate: async () => ({ id: 'local:user:workspace', kind: 'person', handle: 'workspace' }),
  })
  const request = mock.method(globalThis, 'fetch', (input, init) => {
    const req = new Request(input, init)
    if (!req.url.startsWith(url + '/') && req.url !== url) throw new Error('Unexpected non-fixture fetch')
    return server.fetch(req)
  })
  process.env.BOARD_TOKEN = 'local-test'
  process.env.BOARD_URL = url
  process.env.BOARD_NAME = 'test'
  globalThis.team = board({ name: 'test' })
  after(async () => {
    delete globalThis.team
    request.mock.restore()
    await backend.close()
  })
}

export async function createMember(db, handle, { internal = true } = {}) {
  const userId = `user-${handle}`
  await db.query('INSERT INTO "user" (id, name, email, "emailVerified") VALUES ($1, $2, $3, true)', [userId, handle, `${handle}@example.test`])
  await db.query('INSERT INTO profile ("userId", handle, "firstName", "lastName") VALUES ($1, $2, $2, $3)', [userId, handle, 'Test'])
  if (internal) await db.query(`INSERT INTO member (id, "userId", "organizationId") VALUES (gen_random_uuid()::text, $1, 'interno')`, [userId])
  return userId
}

export async function grantAccess(db, userId, clientId, scopes = ['board:read', 'board:write']) {
  await db.query(`INSERT INTO "oauthClient" (id, "clientId", name, "redirectUris") VALUES ($1, $1, $1, '[]') ON CONFLICT DO NOTHING`, [
    clientId,
  ])
  const issuedAt = Math.floor(Date.now() / 1000)
  const grantedAt = new Date(issuedAt * 1000)
  await db.query(
    `INSERT INTO "oauthConsent" (id, "userId", "clientId", scopes, "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $5)`,
    [`${userId}/${clientId}`, userId, clientId, JSON.stringify(scopes), grantedAt],
  )
  await db.query(`INSERT INTO space_connection ("userId","clientId","organizationId") VALUES ($1,$2,'interno') ON CONFLICT DO NOTHING`, [
    userId,
    clientId,
  ])
  return { userId, clientId, scopes, issuedAt }
}
