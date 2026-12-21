import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createMember, joinChannel, testWorkspace } from '../testing/workspace.mjs'
import { channelAccess, INTERNAL_SCOPE } from './visibility.ts'

const { db, team } = await testWorkspace({ sharedBoard: true })

test('the channel directory gives each readable channel the people who can be mentioned there', async () => {
  const { channelDirectory, openChannel } = await import('./directory.ts')
  const { listMentionable } = await import('../people.ts')
  const { peopleIn } = await import('../mentions.ts')
  const viewer = { userId: await createMember(db, 'gino'), handle: 'gino', isAdmin: false }
  const colleague = await createMember(db, 'pia')
  const other = await createMember(db, 'leo')
  await openChannel(team.as('leo'), 'pubblico', other, false)
  await openChannel(team.as('gino'), 'riservato', viewer.userId, true)
  await joinChannel(db, 'riservato', colleague)
  await openChannel(team.as('pia'), 'altrui', colleague, true)
  const access = await channelAccess(db, viewer.userId, INTERNAL_SCOPE)
  const directory = await channelDirectory(viewer, access)
  assert.equal(directory.viewer, 'gino')
  assert.deepEqual(
    directory.channels.map(({ path, isPrivate }) => [path, isPrivate]),
    [
      ['generale', false],
      ['pubblico', false],
      ['riservato', true],
    ]
  )
  assert.deepEqual(Object.keys(directory.private), ['riservato'])
  assert.deepEqual(directory.everyone, await listMentionable(viewer))
  await Promise.all(
    directory.channels.map(async ({ path }) => {
      assert.deepEqual(peopleIn(directory, path), await listMentionable(viewer, { path, isPrivate: access.memberOf.has(path) }))
    })
  )
  assert.deepEqual(
    peopleIn(directory, 'riservato').people.map(({ handle }) => handle),
    ['gino', 'pia']
  )
  assert.ok(directory.everyone.people.some(({ handle }) => handle === 'leo'))
})
