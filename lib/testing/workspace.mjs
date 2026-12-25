import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, mock } from 'node:test'

import { BOARD_CACHE } from '../board/connection.ts'
import { INTERNAL } from '../spaces/model.ts'
import { change, testDatabase } from './database.mjs'
import { isolateProcess } from './environment.mjs'

export const testWorkspace = async ({ sharedBoard = false, watch, channels = [], origin } = {}) => {
  isolateProcess({ origin })
  const { db } = await testDatabase()
  const { channelAccess, INTERNAL_SCOPE } = await import('../channels/visibility.ts')
  await registerChannels(db, channels)
  const cwd = process.cwd()
  const dir = await mkdtemp(path.join(tmpdir(), 't-board-test-'))
  process.chdir(dir)
  if (sharedBoard) {
    await sharedBoardForTest(watch)
  }
  const { pool } = await import('../db/index.ts')
  after(async () => {
    await pool.end()
    process.chdir(cwd)
    await rm(dir, { recursive: true, force: true })
  })
  const { team } = await import('../board.ts')
  const rootOf = async (id) => {
    const { message } = await team.thread(id)
    return message
  }
  const stateOf = async (id) => {
    const { task } = await rootOf(id)
    return task.state
  }
  const person = async (handle) => ({ userId: await createMember(db, handle), handle, isAdmin: false })
  const accessOf = async ({ userId }) => await channelAccess(db, userId, INTERNAL_SCOPE)
  return { db, team, rootOf, stateOf, person, accessOf }
}

export const MANY_CHANNELS = Array.from({ length: 180 }, (_, i) => `practice-archive-client-${String(i).padStart(3, '0')}`)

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
  mock.method(globalThis, 'fetch', async (input, init) => {
    const req = new Request(input, init)
    if (!req.url.startsWith(`${url}/`) && req.url !== url) {
      throw new Error('Unexpected non-fixture fetch')
    }
    return await server.fetch(req)
  })
  process.env.BOARD_TOKEN = 'local-test'
  process.env.BOARD_URL = url
  globalThis[BOARD_CACHE] = board({ name: 'test' })
  after(async () => {
    await backend.close()
  })
}

const insertUser = change('INSERT INTO "user" (id, name, email, "emailVerified") VALUES ($1, $2, $3, $4)')

export const createMember = async (db, handle, { internal = true, onboarded = true, verified = true } = {}) => {
  const userId = `user-${handle}`
  await insertUser(db, userId, onboarded ? handle : '', `${handle}@example.test`, verified)
  if (onboarded) {
    await completeProfile(db, userId, handle)
  }
  if (internal) {
    await joinSpace(db, userId, INTERNAL, 'team')
  }
  return userId
}

export const completeProfile = change(`INSERT INTO profile ("userId", handle, "firstName", "lastName") VALUES ($1, $2, $2, 'Test')`)

export const joinSpace = change('INSERT INTO member (id, "userId", "organizationId", side) VALUES (gen_random_uuid()::text, $1, $2, $3)')

export const suspend = change('UPDATE "user" SET "suspendedAt" = now() WHERE id = $1')

export const reinstate = change('UPDATE "user" SET "suspendedAt" = NULL WHERE id = $1')

export const deleteAccount = change('DELETE FROM "user" WHERE id = $1')

export const openSession = change(
  `INSERT INTO session (id, token, "userId", "expiresAt", "createdAt", "updatedAt")
     VALUES ($1, $1, $1, now() + interval '1 day', now(), now())`
)

export const makePrivate = change('INSERT INTO private_channel (path, "ownerUserId") VALUES ($1, $2)')

export const registerChannels = async (db, channels) => {
  const { registerInternalChannel } = await import('../channels/visibility.ts')
  await Promise.all(channels.map(async (channel) => await registerInternalChannel(db, channel)))
}

export const unregisterChannels = change('DELETE FROM space_channel WHERE path = ANY($1::text[])')

export const joinChannel = change('INSERT INTO channel_member (path, "userId") VALUES ($1, $2)')

export const leaveChannel = change('DELETE FROM channel_member WHERE path = $1 AND "userId" = $2')

export const archiveChannel = change('INSERT INTO archived_channel (path) VALUES ($1)')

export const registerClient = change(
  `INSERT INTO "oauthClient" (id, "clientId", name, "redirectUris") VALUES ($1, $1, $1, '[]') ON CONFLICT DO NOTHING`
)

export const setClientDisabled = change('UPDATE "oauthClient" SET disabled = $2 WHERE "clientId" = $1')

export const grantAccess = async (db, userId, clientId, spaceId, scopes = ['board:read', 'board:write']) => {
  const { bindConnection } = await import('../connections/consent.ts')
  await registerClient(db, clientId)
  const purpose = spaceId === INTERNAL ? '' : 'Revisione e preconsegna'
  assert.equal(await bindConnection(userId, clientId, { spaceId, purpose }), true)
  const issuedAt = Math.floor(Date.now() / 1000)
  const grantedAt = new Date(issuedAt * 1000)
  await db.$client.query(
    `INSERT INTO "oauthConsent" (id, "userId", "clientId", scopes, "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $5)`,
    [`${userId}/${clientId}`, userId, clientId, JSON.stringify(scopes), grantedAt]
  )
  return { userId, clientId, scopes, issuedAt }
}

export const withdrawConsent = change('DELETE FROM "oauthConsent" WHERE "userId" = $1 AND "clientId" = $2')

export const setConsentScopes = change('UPDATE "oauthConsent" SET scopes = to_jsonb($2::text[]) WHERE "userId" = $1')

export const setConsentResource = change('UPDATE "oauthConsent" SET resources = jsonb_build_array($2::text) WHERE "userId" = $1')

export const renewConsent = change(
  `UPDATE "oauthConsent" SET scopes = to_jsonb($2::text[]), "updatedAt" = "updatedAt" + interval '1 second' WHERE "userId" = $1`
)

export const issueRefreshToken = change(
  `INSERT INTO "oauthRefreshToken" (id, token, "userId", "clientId", "createdAt", "expiresAt", scopes)
     VALUES ($1, $1, $2, $3, $4, now() + interval '1 day', '["board:read","board:write"]')`
)

export const storeSubscription = async (db, { id, userId, clientId, name, args }) => {
  await db.$client.query(
    `INSERT INTO mcp_event_subscription (id, "sourceId", "consentId", principal, name, arguments, "operationId")
       VALUES ($1, 'source', $2, 'principal', $3, $4, 'operation')`,
    [id, `${userId}/${clientId}`, name, args]
  )
}
