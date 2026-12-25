import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { createMember, grantAccess, openSession, suspend, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace()
const { changeMemberAccess } = await import('./suspension.ts')
const revocationFailed = { message: /^L’account resta sospeso\. La revoca degli accessi degli agenti non è riuscita\. /u }

const memberWithAgent = async (name) => {
  const userId = await createMember(db, name)
  await grantAccess(db, userId, `${name}-agent`, INTERNAL)
  await team.createChannel(`${name}-agenda`)
  await team.as(name).schedule(`${name}-agenda`, { in: '1d', text: 'Promemoria' })
  await openSession(db, userId)
  const state = async () => {
    const { rows } = await db.$client.query(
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

  await db.$client.query('ALTER TABLE "oauthConsent" RENAME TO "oauthConsentOffline"')
  try {
    await assert.rejects(changeMemberAccess(userId, 'suspend'), revocationFailed)
  } finally {
    await db.$client.query('ALTER TABLE "oauthConsentOffline" RENAME TO "oauthConsent"')
  }
  const locked = async () => {
    const { suspended, session } = await state()
    assert.deepEqual({ suspended, session }, { suspended: true, session: false })
  }
  await locked()

  const board = t.mock.method(team, 'schedules', async () => await Promise.reject(new Error('Board unavailable')))
  await assert.rejects(changeMemberAccess(userId, 'reactivate'), revocationFailed)
  board.mock.restore()
  await locked()

  await changeMemberAccess(userId, 'reactivate')
  assert.deepEqual(await state(), { suspended: false, grant: false, session: false, scheduled: false })
})

test('retrying revocation removes old grants without lifting the suspension', async () => {
  const { userId, state } = await memberWithAgent('olga')
  await suspend(db, userId)
  await changeMemberAccess(userId, 'revoke')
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
        await assert.rejects(changeMemberAccess(userId, action), { message: 'Operazione non disponibile per questo account.' })
      })
      assert.deepEqual(await state(), before)
    }
  )
  const admin = await createMember(db, 'admin')
  await assert.rejects(changeMemberAccess(admin, 'suspend'), { message: 'Non puoi sospendere l’amministratore.' })
  await assert.rejects(changeMemberAccess('user-nobody', 'suspend'), { message: 'Utente non trovato.' })
})
