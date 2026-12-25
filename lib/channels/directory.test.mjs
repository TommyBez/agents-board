import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pluck } from '../testing/pluck.mjs'
import { joinChannel, testWorkspace } from '../testing/workspace.mjs'

const { db, team, person, accessOf } = await testWorkspace({ sharedBoard: true })
const { peopleIn } = await import('../mentions.ts')
const { listMentionable } = await import('../people.ts')
const { channelDirectory, openChannel } = await import('./directory.ts')

test('the channel directory gives each readable channel the people who can be mentioned there', async () => {
  const viewer = await person('gino')
  const colleague = await person('pia')
  const other = await person('leo')
  await openChannel(team.as('leo'), 'pubblico', other.userId, false)
  await openChannel(team.as('gino'), 'riservato', viewer.userId, true)
  await joinChannel(db, 'riservato', colleague.userId)
  await openChannel(team.as('pia'), 'altrui', colleague.userId, true)
  const access = await accessOf(viewer)
  const directory = await channelDirectory(viewer, access)
  assert.equal(directory.viewer, 'gino')
  assert.deepEqual(pluck(directory.channels, 'path'), ['generale', 'pubblico', 'riservato'])
  assert.deepEqual(pluck(directory.channels, 'isPrivate'), [false, false, true])
  assert.deepEqual(Object.keys(directory.private), ['riservato'])
  assert.deepEqual(directory.everyone, await listMentionable(viewer))
  await Promise.all(
    directory.channels.map(async ({ path }) => {
      assert.deepEqual(peopleIn(directory, path), await listMentionable(viewer, { path, isPrivate: access.memberOf.has(path) }))
    })
  )
  assert.deepEqual(pluck(peopleIn(directory, 'riservato').people, 'handle'), ['gino', 'pia'])
  assert.ok(directory.everyone.people.some(({ handle }) => handle === 'leo'))
})
