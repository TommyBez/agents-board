import assert from 'node:assert/strict'
import { test } from 'node:test'

import { testDatabase } from '../testing/database.mjs'
import { createMember, storeDecision } from '../testing/workspace.mjs'

const BEFORE_MANDATORY_DECIDER = 14

test('a question without a decider is dropped, the others stay', async () => {
  const { db, migrateTheRest } = await testDatabase({ migrations: BEFORE_MANDATORY_DECIDER })
  const anna = await createMember(db, 'anna')
  await storeDecision(db, { taskId: 'nobody', deciderId: null })
  await storeDecision(db, { taskId: 'anna', deciderId: anna })
  await migrateTheRest()
  const { rows } = await db.$client.query('SELECT "taskId", "deciderId" FROM space_decision')
  assert.deepEqual(rows, [{ taskId: 'anna', deciderId: anna }])
  await assert.rejects(storeDecision(db, { taskId: 'later', deciderId: null }), { column: 'deciderId' })
})
