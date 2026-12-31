import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createMember, joinChannel, makePrivate, registerChannel, sessionOf, testWorkspace, INTERNAL_SPACE } from '../testing/workspace.mjs'

const { db } = await testWorkspace()

test('the channel directory gives each readable channel the people who can be mentioned there', async () => {
  const { channelDirectory } = await import('./directory.ts')
  const { openChannel } = await import('./manage.ts')
  const { mentionable } = await import('../spaces/directory.ts')
  const { peopleIn } = await import('../mentions.ts')
  const viewer = { userId: await createMember(db, 'gino'), handle: 'gino', isAdmin: false }
  const colleague = await createMember(db, 'pia')
  const other = await createMember(db, 'leo')
  await openChannel(INTERNAL_SPACE, 'public', { userId: other, isPrivate: false })
  const path = 'general/0a1b2c3d'
  await registerChannel(db, { path, name: 'confidential' })
  await makePrivate(db, path, viewer.userId)
  await joinChannel(db, path, viewer.userId)
  await joinChannel(db, path, colleague)
  await openChannel(INTERNAL_SPACE, 'others', { userId: colleague, isPrivate: true })
  const session = await sessionOf(viewer)
  const directory = await channelDirectory(session)
  assert.equal(directory.viewer, 'gino')
  assert.deepEqual(directory.channels, [
    { name: 'confidential', isPrivate: true, audience: 'Private · gino, pia' },
    { name: 'general', isPrivate: false, audience: 'Read by the whole Team' },
    { name: 'public', isPrivate: false, audience: 'Read by the whole Team' },
  ])
  assert.deepEqual(Object.keys(directory.private), ['confidential'])
  assert.deepEqual(directory.everyone, await mentionable(INTERNAL_SPACE))
  await Promise.all(
    session.access.channels.map(async (channel) => {
      assert.deepEqual(peopleIn(directory, channel.name), await mentionable(INTERNAL_SPACE, { channel }))
    })
  )
  assert.deepEqual(
    peopleIn(directory, 'confidential').people.map(({ handle }) => handle),
    ['gino', 'pia']
  )
  assert.ok(directory.everyone.people.some(({ handle }) => handle === 'leo'))
})
