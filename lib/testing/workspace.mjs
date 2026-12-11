import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'node:test'
import { testDatabase } from './database.mjs'

export async function testWorkspace() {
  const { db, skip } = await testDatabase()
  if (skip) return { skip }
  const cwd = process.cwd()
  const dir = await mkdtemp(join(tmpdir(), 'bacheca-test-'))
  process.chdir(dir)
  for (const name of ['BOARD_URL', 'BOARD_NAME', 'BOARD_PROFILE', 'VERCEL', 'VERCEL_URL', 'VERCEL_OIDC_TOKEN', 'RESEND_API_KEY', 'MCP_RESOURCE_URL']) {
    delete process.env[name]
  }
  process.env.NODE_ENV = 'test'
  process.env.BETTER_AUTH_URL = 'http://localhost:3000'
  process.env.ADMIN_EMAIL = 'admin@example.test'
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('hex')

  const { pool } = await import('../db/index.ts')
  after(async () => {
    await pool.end()
    process.chdir(cwd)
    await rm(dir, { recursive: true, force: true })
  })
  const { team } = await import('../board.ts')
  return { db, team, skip }
}

export async function createMember(db, handle) {
  const userId = `user-${handle}`
  await db.query('INSERT INTO "user" (id, name, email, "emailVerified") VALUES ($1, $2, $3, true)', [userId, handle, `${handle}@example.test`])
  await db.query('INSERT INTO profile ("userId", handle, "firstName", "lastName", "onboardedAt") VALUES ($1, $2, $2, $3, now())', [userId, handle, 'Test'])
  return userId
}

export async function grantAccess(db, userId, clientId, scopes = ['board:read', 'board:write']) {
  await db.query(`INSERT INTO "oauthClient" (id, "clientId", name, "redirectUris") VALUES ($1, $1, $1, '[]') ON CONFLICT DO NOTHING`, [clientId])
  await db.query(
    `INSERT INTO "oauthConsent" (id, "userId", "clientId", scopes, "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, now(), now())`,
    [`${userId}/${clientId}`, userId, clientId, JSON.stringify(scopes)],
  )
  return { userId, clientId, scopes, issuedAt: Math.floor(Date.now() / 1000) }
}
