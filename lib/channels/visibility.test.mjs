import assert from 'node:assert/strict'
import { test } from 'node:test'

import { newSharedPath } from '../spaces/model.ts'
import { createMember, deleteAccount, testWorkspace } from '../testing/workspace.mjs'
import { channelVisibility, INTERNAL_SCOPE, registerInternalChannel } from './visibility.ts'

const { db, team, accessOf } = await testWorkspace()
const { openChannel } = await import('./directory.ts')

test('a private channel keeps its owner account, so it never turns public', async () => {
  const owner = await createMember(db, 'owner')
  const colleague = await createMember(db, 'colleague')
  assert.equal(await openChannel(team.as('owner'), 'segreto', owner, true), 'created')
  await assert.rejects(deleteAccount(db, owner))
  assert.equal(await channelVisibility(db, 'segreto', colleague, INTERNAL_SCOPE), 'forbidden')
})

test('a Board channel that Interno never registered, or with a name reserved for client spaces, stays closed to it', async () => {
  const userId = await createMember(db, 'member')
  const reserved = newSharedPath()
  await Promise.all(
    ['sconosciuto', reserved].map(async (path) => {
      await team.as('member').post(path, 'Un messaggio')
      assert.equal(await openChannel(team.as('member'), path, userId, false), 'taken')
    })
  )
  await assert.rejects(registerInternalChannel(db, reserved))
  const { allowed } = await accessOf({ userId })
  assert.deepEqual([...allowed], ['generale'])
})
