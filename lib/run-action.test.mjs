import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ACTION_FAILED } from './action-result.ts'
import { INTERNAL } from './spaces/identity.ts'
import { actingAs } from './testing/actions.mjs'
import { createPilot } from './testing/spaces.mjs'
import { createMember, testWorkspace } from './testing/workspace.mjs'

const { db } = await testWorkspace()
const { attemptAction, runInSpace } = await import('./run-action.ts')
const { notFound, redirect } = await import('next/navigation')

test('an action that redirects or finds nothing leaves the navigation to Next.js', async () => {
  await assert.rejects(
    attemptAction(() => redirect('/spaces/internal/c/general')),
    (error) => error.digest.startsWith('NEXT_REDIRECT;') && error.digest.includes(';/spaces/internal/c/general;')
  )
  await assert.rejects(
    attemptAction(() => notFound()),
    (error) => error.digest === 'NEXT_HTTP_ERROR_FALLBACK;404'
  )
})

test('an unexpected failure becomes the fallback wording of the action', async (t) => {
  t.mock.method(console, 'error', () => {})
  assert.deepEqual(await attemptAction(async () => await Promise.reject(new Error('boom'))), { ok: false, error: ACTION_FAILED })
  assert.deepEqual(await attemptAction(async () => await Promise.reject(new Error('boom')), 'Sending failed.'), {
    ok: false,
    error: 'Sending failed.',
  })
  assert.deepEqual(await attemptAction(() => ({ ok: true, id: 'x' })), { ok: true, id: 'x' })
})

test('an action runs in a space only for whoever is in it and has a profile', async (t) => {
  const { customer, path } = await createPilot(db)
  const newcomer = await createMember(db, 'newcomer', { onboarded: false })
  const run = async (userId, space) =>
    await actingAs(
      t,
      userId,
      async () =>
        await runInSpace(space, async ({ member, space: { id }, access }) => await Promise.resolve({ ok: true, member, id, access }))
    )
  const { ok, member, access } = await run(customer.userId, path)
  assert.equal(ok, true)
  assert.equal(member.handle, 'giulia')
  assert.deepEqual([...access.allowed], [path])
  const unavailable = { ok: false, error: 'Space not available.' }
  assert.deepEqual(await run(customer.userId, INTERNAL), unavailable)
  assert.deepEqual(await run('user-admin', 's-000000000000000000000000'), unavailable)
  assert.deepEqual(await run(newcomer, INTERNAL), { ok: false, error: 'Complete your profile first.' })
  assert.deepEqual(await run(null, INTERNAL), { ok: false, error: 'Your session has expired. Sign in again.' })
})
