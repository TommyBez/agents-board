import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { pluck } from '../testing/pluck.mjs'
import { createMember, grantAccess, testWorkspace } from '../testing/workspace.mjs'

const { db: sql } = await testWorkspace()
const { db } = await import('../db/index.ts')
const { checkGrant } = await import('../mcp/grant.ts')
const { revokeGrants } = await import('./revoke.ts')

test('revoking several connections leaves every other pair of person and client alone', async () => {
  const alice = { userId: await createMember(sql, 'alice') }
  const bruno = { userId: await createMember(sql, 'bruno') }
  const grants = [
    { ...alice, clientId: 'reviewer' },
    { ...bruno, clientId: 'writer' },
    { ...alice, clientId: 'writer' },
    { ...bruno, clientId: 'reviewer' },
  ]
  const tokens = await Array.fromAsync(grants, async ({ userId, clientId }) => await grantAccess(sql, userId, clientId, INTERNAL))
  const liveAfterRevoking = async (revoked) => {
    await db.transaction(async (tx) => {
      await revokeGrants(tx, revoked)
    })
    return pluck(await Promise.all(tokens.map(async (token) => await checkGrant(token))), 'ok')
  }

  assert.deepEqual(await liveAfterRevoking([]), [true, true, true, true])
  assert.deepEqual(await liveAfterRevoking(grants.slice(0, 2)), [false, false, true, true])
  assert.deepEqual(await liveAfterRevoking([alice]), [false, false, false, true])
})
