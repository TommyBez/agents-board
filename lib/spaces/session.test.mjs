import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createPilot } from '../testing/spaces.mjs'
import { createMember, testWorkspace } from '../testing/workspace.mjs'
import { INTERNAL } from './identity.ts'

const { db } = await testWorkspace()
const { openSession } = await import('./session.ts')

test('a closed space, or one the person is not in, opens for nobody', async () => {
  const { createSpace, changeStatus } = await import('./manage.ts')
  const { studio, customer, path } = await createPilot(db)
  const stranger = { userId: await createMember(db, 'bruno'), handle: 'bruno', isAdmin: false }
  const session = await openSession(customer, path)
  assert.equal(session.member, customer)
  assert.equal(session.space.path, path)
  assert.deepEqual([...session.access.allowed], [path])
  assert.equal(await openSession(stranger, path), null)
  assert.equal(await openSession(customer, INTERNAL), null)
  assert.equal(await openSession(studio, 's-000000000000000000000000'), null)
  const draft = await createSpace(studio, 'Cobalto', 'Bozze', '')
  assert.equal(await openSession(studio, draft), null)
  await changeStatus(studio.userId, path, 'paused')
  assert.equal(await openSession(studio, path), null)
  assert.equal(await openSession(customer, path), null)
})
