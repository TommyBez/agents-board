import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { createMember, grantAccess, testWorkspace } from '../testing/workspace.mjs'

const { db: sql } = await testWorkspace()

test('revoking several connections leaves every other pair of person and client alone', async () => {
  const { db } = await import('../db/index.ts')
  const { checkGrant } = await import('../mcp/grant.ts')
  const { revokeGrants } = await import('./revoke.ts')
  const alice = await createMember(sql, 'alice')
  const bruno = await createMember(sql, 'bruno')
  const reviewer = await grantAccess(sql, alice, 'reviewer', INTERNAL)
  const writer = await grantAccess(sql, bruno, 'writer', INTERNAL)
  const spared = [await grantAccess(sql, alice, 'writer', INTERNAL), await grantAccess(sql, bruno, 'reviewer', INTERNAL)]
  const live = async (tokens) => {
    const grants = await Promise.all(tokens.map(async (token) => await checkGrant(token)))
    return grants.map(({ ok }) => ok)
  }

  await db.transaction(async (tx) => {
    await revokeGrants(tx, [])
  })
  assert.deepEqual(await live([reviewer, writer, ...spared]), [true, true, true, true])

  await db.transaction(async (tx) => {
    await revokeGrants(tx, [
      { userId: alice, clientId: 'reviewer' },
      { userId: bruno, clientId: 'writer' },
    ])
  })
  assert.deepEqual(await live([reviewer, writer]), [false, false])
  assert.deepEqual(await live(spared), [true, true])

  await db.transaction(async (tx) => {
    await revokeGrants(tx, [{ userId: alice }])
  })
  assert.deepEqual(await live(spared), [false, true])
})
