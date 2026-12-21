import assert from 'node:assert/strict'
import { test } from 'node:test'

import { notFound, redirect } from 'next/navigation'

import { ACTION_FAILED } from './action-result.ts'
import { testDatabase } from './testing/database.mjs'

await testDatabase()
const { attemptAction } = await import('./run-action.ts')

test('an action that redirects or finds nothing leaves the navigation to Next.js', async () => {
  await assert.rejects(
    attemptAction(async () => redirect('/c/generale')),
    (error) => error.digest.startsWith('NEXT_REDIRECT;') && error.digest.includes(';/c/generale;')
  )
  await assert.rejects(
    attemptAction(async () => notFound()),
    (error) => error.digest === 'NEXT_HTTP_ERROR_FALLBACK;404'
  )
})

test('an unexpected failure becomes the Italian wording of the action', async (t) => {
  t.mock.method(console, 'error', () => {})
  assert.deepEqual(
    await attemptAction(async () => {
      throw new Error('boom')
    }),
    { ok: false, error: ACTION_FAILED }
  )
  assert.deepEqual(
    await attemptAction(async () => {
      throw new Error('boom')
    }, 'Invio non riuscito.'),
    {
      ok: false,
      error: 'Invio non riuscito.',
    }
  )
  assert.deepEqual(await attemptAction(async () => ({ ok: true, id: 'x' })), { ok: true, id: 'x' })
})
