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

test('a Board channel that Interno never registered, or with a name reserved for client spaces, stays closed to it', async () => {
  const { openChannel } = await import('./directory.ts')
  const { channelAccess, INTERNAL_SCOPE, registerInternalChannels } = await import('./visibility.ts')
  const { newSharedPath } = await import('../spaces/identity.ts')
  const member = await createMember(db, 'member')
  const reserved = newSharedPath()
  await Promise.all(
    ['sconosciuto', reserved].map(async (path) => {
      await team.as('member').post(path, 'Un messaggio')
      assert.equal(await openChannel(team.as('member'), path, member, false), 'taken')
    })
  )
  await registerInternalChannels(db, [reserved])
  const access = await channelAccess(db, member, INTERNAL_SCOPE)
  assert.deepEqual([...access.allowed], ['generale'])
})
