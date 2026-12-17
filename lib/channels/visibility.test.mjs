import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMember, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace()

test('a private channel keeps its owner account, so it never turns public', async () => {
  const { openChannel } = await import('./directory.ts')
  const { channelVisibility, INTERNAL_SCOPE } = await import('./visibility.ts')
  const owner = await createMember(db, 'owner')
  const colleague = await createMember(db, 'colleague')
  assert.equal(await openChannel(team.as('owner'), 'segreto', owner, true), 'created')
  await assert.rejects(db.query('DELETE FROM "user" WHERE id = $1', [owner]))
  assert.equal(await channelVisibility(db, 'segreto', colleague, INTERNAL_SCOPE), 'forbidden')
})
