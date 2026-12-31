import assert from 'node:assert/strict'
import { after, mock } from 'node:test'

import { BOARD_CACHE } from '../board/connection.ts'
import { INTERNAL } from '../spaces/identity.ts'
import { testDatabase } from './database.mjs'
import { isolateProcess } from './environment.mjs'

export const INTERNAL_SPACE = { id: INTERNAL, path: INTERNAL, side: 'team' }

export const testWorkspace = async ({ watch, channels = [] } = {}) => {
  isolateProcess()
  const { db } = await testDatabase()
  await Promise.all(
    channels.map(async (name) => {
      await registerChannel(db, { path: name, name })
    })
  )
  if (!globalThis[BOARD_CACHE]) {
    await sharedBoardForTest(watch)
  }
  const { pool } = await import('../db/index.ts')
  after(async () => {
    await pool.end()
  })
  const { team } = await import('../board.ts')
  return { db, team }
}

const sharedBoardForTest = async (watch) => {
  const { board } = await import('@vercel/board')
  const { local } = await import('@vercel/board/backend-local')
  const backend = local({ memory: true })
  const url = 'http://127.0.0.1:4141/api/board'
  const server = board({
    url,
    backend,
    watch,
    authenticate: () => ({ id: 'local:user:workspace', kind: 'person', handle: 'workspace' }),
  })
  const localFetch = globalThis.fetch
  const request = mock.method(globalThis, 'fetch', async (input, init) => {
    const req = new Request(input, init)
    if (!req.url.startsWith(`${url}/`) && req.url !== url) {
      if (new URL(req.url).hostname !== '127.0.0.1') {
        throw new Error('Unexpected non-fixture fetch')
      }
      return await localFetch(req)
    }
    return await server.fetch(req)
  })
  process.env.BOARD_TOKEN = 'local-test'
  process.env.BOARD_URL = url
  globalThis[BOARD_CACHE] = board({ name: 'test' })
  after(async () => {
    globalThis[BOARD_CACHE] = undefined
    request.mock.restore()
    await backend.close()
  })
}

export const createMember = async (db, handle, { internal = true, manager = false, onboarded = true, verified = true } = {}) => {
  const userId = `user-${handle}`
  await db.$client.query('INSERT INTO "user" (id, name, email, "emailVerified") VALUES ($1, $2, $3, $4)', [
    userId,
    onboarded ? handle : '',
    `${handle}@example.test`,
    verified,
  ])
  if (onboarded) {
    await completeProfile(db, userId, handle)
  }
  if (internal) {
    await joinSpace(db, userId, INTERNAL, 'team', manager ? 'owner' : 'member')
  }
  return userId
}

export const createAdministrator = async (db, handle) => ({
  userId: await createMember(db, handle),
  handle,
  isAdmin: true,
})

export const completeProfile = async (db, userId, handle) => {
  await db.$client.query('INSERT INTO profile ("userId", handle, "firstName", "lastName") VALUES ($1, $2, $2, $3)', [
    userId,
    handle,
    'Test',
  ])
}

export const joinSpace = async (db, userId, spaceId, side, role = 'member') => {
  await db.$client.query(
    `INSERT INTO member (id, "userId", "organizationId", side, role, "welcomedAt") VALUES (gen_random_uuid()::text, $1, $2, $3, $4, now())`,
    [userId, spaceId, side, role]
  )
}

export const suspend = async (db, userId) => {
  await db.$client.query('UPDATE "user" SET "suspendedAt" = now() WHERE id = $1', [userId])
}

export const reinstate = async (db, userId) => {
  await db.$client.query('UPDATE "user" SET "suspendedAt" = NULL WHERE id = $1', [userId])
}

export const deleteAccount = async (db, userId) => {
  await db.$client.query('DELETE FROM "user" WHERE id = $1', [userId])
}

export const openSession = async (db, userId) => {
  await db.$client.query(
    `INSERT INTO session (id, token, "userId", "expiresAt", "createdAt", "updatedAt")
       VALUES ($1, $1, $1, now() + interval '1 day', now(), now())`,
    [userId]
  )
}

export const sessionOf = async (member, spaceId = INTERNAL) => {
  const { openSession: enter } = await import('../spaces/session.ts')
  return await enter(member, spaceId)
}

export const makePrivate = async (db, channel, ownerUserId) => {
  await db.$client.query('INSERT INTO private_channel (path, "ownerUserId") VALUES ($1, $2)', [channel, ownerUserId])
}

export const registerChannel = async (db, { path: channel, name, spaceId = INTERNAL }) => {
  await db.$client.query('INSERT INTO space_channel (path, name, "organizationId") VALUES ($1, $2, $3)', [channel, name, spaceId])
}

export const channelPathOf = async (db, spaceId, name) => {
  const { rows } = await db.$client.query('SELECT path FROM space_channel WHERE "organizationId" = $1 AND name = $2', [spaceId, name])
  return rows.at(0)?.path
}

export const unregisterChannels = async (db, channels) => {
  await db.$client.query('DELETE FROM space_channel WHERE path = ANY($1::text[])', [channels])
}

export const joinChannel = async (db, channel, userId) => {
  await db.$client.query('INSERT INTO channel_member (path, "userId") VALUES ($1, $2)', [channel, userId])
}

export const leaveChannel = async (db, channel, userId) => {
  await db.$client.query('DELETE FROM channel_member WHERE path = $1 AND "userId" = $2', [channel, userId])
}

export const archiveChannel = async (db, channel) => {
  await db.$client.query('INSERT INTO archived_channel (path) VALUES ($1)', [channel])
}

export const registerClient = async (db, clientId) => {
  await db.$client.query(
    `INSERT INTO "oauthClient" (id, "clientId", name, "redirectUris") VALUES ($1, $1, $1, '[]') ON CONFLICT DO NOTHING`,
    [clientId]
  )
}

export const setClientDisabled = async (db, clientId, disabled) => {
  await db.$client.query('UPDATE "oauthClient" SET disabled = $2 WHERE "clientId" = $1', [clientId, disabled])
}

export const grantAccess = async (db, userId, clientId, spaceId, scopes = ['board:read', 'board:write']) => {
  const { bindConnection } = await import('../connections/consent.ts')
  await registerClient(db, clientId)
  const defaultAccess = scopes.includes('board:write') ? 'write' : 'read'
  const spaces = Array.isArray(spaceId)
    ? spaceId.map((entry) => (typeof entry === 'string' ? { spaceId: entry, access: defaultAccess } : entry))
    : [{ spaceId, access: defaultAccess }]
  assert.equal(await bindConnection(userId, clientId, { spaces }), true)
  const issuedAt = Math.floor(Date.now() / 1000)
  const grantedAt = new Date(issuedAt * 1000)
  await db.$client.query(
    `INSERT INTO "oauthConsent" (id, "userId", "clientId", scopes, "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $5)`,
    [`${userId}/${clientId}`, userId, clientId, JSON.stringify(scopes), grantedAt]
  )
  return { userId, clientId, scopes, issuedAt }
}

export const withdrawConsent = async (db, userId, clientId) => {
  await db.$client.query('DELETE FROM "oauthConsent" WHERE "userId" = $1 AND "clientId" = $2', [userId, clientId])
}

export const setConsentScopes = async (db, userId, scopes) => {
  await db.$client.query('UPDATE "oauthConsent" SET scopes = $2 WHERE "userId" = $1', [userId, JSON.stringify(scopes)])
}

export const setConsentResource = async (db, userId, resource) => {
  await db.$client.query('UPDATE "oauthConsent" SET resources = $2 WHERE "userId" = $1', [userId, JSON.stringify([resource])])
}

export const renewConsent = async (db, userId, scopes) => {
  await db.$client.query(`UPDATE "oauthConsent" SET scopes = $2, "updatedAt" = "updatedAt" + interval '1 second' WHERE "userId" = $1`, [
    userId,
    JSON.stringify(scopes),
  ])
}

export const issueRefreshToken = async (db, { id, userId, clientId, createdAt }) => {
  await db.$client.query(
    `INSERT INTO "oauthRefreshToken" (id, token, "clientId", "userId", "expiresAt", "createdAt", scopes)
       VALUES ($1, $1, $2, $3, now() + interval '1 day', $4, '["board:read","board:write"]')`,
    [id, clientId, userId, createdAt]
  )
}

export const storeDecision = async (
  db,
  { taskId, deciderId, spaceId = INTERNAL, version = 1, status = 'waiting', choice = null, replyId = null }
) => {
  await db.$client.query(
    `INSERT INTO space_decision
       (id, "organizationId", "taskId", version, epoch, fingerprint, "requestedBy", "deciderId", side, question, consequence, status, choice,
        "replyId", "expiresAt")
       VALUES ($1::text || '-v' || $4::int, $2, $1, $4, 1, 'fingerprint', 'atlas', $3, 'team', 'Shall we go ahead?', 'The note goes out.', $5, $6,
        $7, now() + interval '7 days')`,
    [taskId, spaceId, deciderId, version, status, choice, replyId]
  )
}

export const storeSubscription = async (db, { id, userId, clientId, name, args }) => {
  await db.$client.query(
    `INSERT INTO mcp_event_subscription (id, "sourceId", "consentId", principal, name, arguments, "operationId")
       VALUES ($1, 'source', $2, 'principal', $3, $4, 'operation')`,
    [id, `${userId}/${clientId}`, name, JSON.stringify(args)]
  )
}
