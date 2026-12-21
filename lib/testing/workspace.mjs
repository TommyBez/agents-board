import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, mock } from 'node:test'

import { BOARD_CACHE } from '../board/connection.ts'
import { INTERNAL } from '../spaces/identity.ts'
import { testDatabase } from './database.mjs'
import { isolateProcess } from './environment.mjs'

export const testWorkspace = async ({ sharedBoard = false, watch, channels = [] } = {}) => {
  isolateProcess()
  const { db } = await testDatabase()
  const { registerInternalChannels } = await import('../channels/visibility.ts')
  await registerInternalChannels(db, channels)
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
  const request = mock.method(globalThis, 'fetch', async (input, init) => {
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
    globalThis[BOARD_CACHE] = undefined
    request.mock.restore()
    await backend.close()
  })
}

export const createMember = async (db, handle, { internal = true, onboarded = true, verified = true } = {}) => {
  const userId = `user-${handle}`
  await db.query('INSERT INTO "user" (id, name, email, "emailVerified") VALUES ($1, $2, $3, $4)', [
    userId,
    onboarded ? handle : '',
    `${handle}@example.test`,
    verified,
  ])
  if (onboarded) {
    await completeProfile(db, userId, handle)
  }
  if (internal) {
    await joinSpace(db, userId, INTERNAL, 'team')
  }
  return userId
}

export const completeProfile = async (db, userId, handle) => {
  await db.query('INSERT INTO profile ("userId", handle, "firstName", "lastName") VALUES ($1, $2, $2, $3)', [userId, handle, 'Test'])
}

export const joinSpace = async (db, userId, spaceId, side) => {
  await db.query(`INSERT INTO member (id, "userId", "organizationId", side) VALUES (gen_random_uuid()::text, $1, $2, $3)`, [
    userId,
    spaceId,
    side,
  ])
}

export const suspend = async (db, userId) => {
  await db.query('UPDATE "user" SET "suspendedAt" = now() WHERE id = $1', [userId])
}

export const reinstate = async (db, userId) => {
  await db.query('UPDATE "user" SET "suspendedAt" = NULL WHERE id = $1', [userId])
}

export const joinChannel = async (db, channel, userId) => {
  await db.query('INSERT INTO channel_member (path, "userId") VALUES ($1, $2)', [channel, userId])
}

export const leaveChannel = async (db, channel, userId) => {
  await db.query('DELETE FROM channel_member WHERE path = $1 AND "userId" = $2', [channel, userId])
}

export const archiveChannel = async (db, channel) => {
  await db.query('INSERT INTO archived_channel (path) VALUES ($1)', [channel])
}

export const registerClient = async (db, clientId) => {
  await db.query(`INSERT INTO "oauthClient" (id, "clientId", name, "redirectUris") VALUES ($1, $1, $1, '[]') ON CONFLICT DO NOTHING`, [
    clientId,
  ])
}

export const setClientDisabled = async (db, clientId, disabled) => {
  await db.query('UPDATE "oauthClient" SET disabled = $2 WHERE "clientId" = $1', [clientId, disabled])
}

export const grantAccess = async (db, userId, clientId, spaceId, scopes = ['board:read', 'board:write']) => {
  const { bindConnection } = await import('../connections/consent.ts')
  await registerClient(db, clientId)
  const purpose = spaceId === INTERNAL ? '' : 'Revisione e preconsegna'
  assert.equal(await bindConnection(userId, clientId, { spaceId, purpose }), true)
  const issuedAt = Math.floor(Date.now() / 1000)
  const grantedAt = new Date(issuedAt * 1000)
  await db.query(
    `INSERT INTO "oauthConsent" (id, "userId", "clientId", scopes, "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $5)`,
    [`${userId}/${clientId}`, userId, clientId, JSON.stringify(scopes), grantedAt]
  )
  return { userId, clientId, scopes, issuedAt }
}

export const withdrawConsent = async (db, userId, clientId) => {
  await db.query('DELETE FROM "oauthConsent" WHERE "userId" = $1 AND "clientId" = $2', [userId, clientId])
}
