import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { createMember, grantAccess, suspend, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace()
const { changeMemberAccess } = await import('./suspension.ts')

const memberWithAgent = async (name) => {
  const userId = await createMember(db, name)
  await grantAccess(db, userId, `${name}-agent`, INTERNAL)
  await team.createChannel(`${name}-agenda`)
  await team.as(name).schedule(`${name}-agenda`, { in: '1d', text: 'Promemoria' })
  await db.query(
    `INSERT INTO session (id, token, "userId", "expiresAt", "createdAt", "updatedAt") VALUES ($1, $1, $1, now() + interval '1 day', now(), now())`,
    [userId]
  )
  const state = async () => {
    const { rows } = await db.query(
      `SELECT "suspendedAt" IS NOT NULL AS suspended,
         EXISTS (SELECT 1 FROM "oauthConsent" WHERE "userId" = u.id) AS "grant",
         EXISTS (SELECT 1 FROM session WHERE "userId" = u.id) AS session
       FROM "user" u WHERE id = $1`,
      [userId]
    )
    const schedules = await team.schedules({})
    const scheduled = schedules.some((schedule) => schedule.channel === `${name}-agenda`)
    return { ...rows[0], scheduled }
  }
  return { userId, state }
}

test('a failed suspension cleanup cannot restore old access when the administrator tries to reactivate', async (t) => {
  t.mock.method(console, 'error', () => {})
  const { userId, state } = await memberWithAgent('nora')

  await db.query('ALTER TABLE "oauthConsent" RENAME TO "oauthConsentOffline"')
  try {
    assert.deepEqual(await changeMemberAccess(userId, 'suspend'), { ok: false, reason: 'revoke_failed' })
  } finally {
    await db.query('ALTER TABLE "oauthConsentOffline" RENAME TO "oauthConsent"')
  }
  const locked = async () => {
    const { suspended, session } = await state()
    assert.deepEqual({ suspended, session }, { suspended: true, session: false })
  }
  await locked()

  const board = t.mock.method(team, 'schedules', async () => {
    throw new Error('Board unavailable')
  })
  assert.deepEqual(await changeMemberAccess(userId, 'reactivate'), { ok: false, reason: 'revoke_failed' })
  board.mock.restore()
  await locked()

  assert.deepEqual(await changeMemberAccess(userId, 'reactivate'), { ok: true })
  assert.deepEqual(await state(), { suspended: false, grant: false, session: false, scheduled: false })
})

test('retrying revocation removes old grants without lifting the suspension', async () => {
  const { userId, state } = await memberWithAgent('olga')
  await suspend(db, userId)
  assert.deepEqual(await changeMemberAccess(userId, 'revoke'), { ok: true })
  const { grant, suspended, scheduled } = await state()
  assert.deepEqual({ grant, suspended, scheduled }, { grant: false, suspended: true, scheduled: false })
})

test('stale or unknown actions, the administrator and missing accounts leave access untouched', async () => {
  const active = await memberWithAgent('piero')
  const suspended = await memberWithAgent('quinto')
  await suspend(db, suspended.userId)
  await Array.fromAsync(
    [
      [active, ['revoke', 'reactivate']],
      [suspended, ['suspend', 'unknown', null]],
    ],
    async ([{ userId, state }, actions]) => {
      const before = await state()
      await Array.fromAsync(actions, async (action) => {
        assert.deepEqual(await changeMemberAccess(userId, action), { ok: false, reason: 'unavailable' })
      })
      assert.deepEqual(await state(), before)
    }
  )
  const admin = await createMember(db, 'admin')
  assert.deepEqual(await changeMemberAccess(admin, 'suspend'), { ok: false, reason: 'administrator' })
  assert.deepEqual(await changeMemberAccess('user-nobody', 'suspend'), { ok: false, reason: 'not_found' })
})
