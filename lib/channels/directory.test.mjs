import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createMember, joinChannel, makePrivate, registerChannel, sessionOf, testWorkspace, INTERNO } from '../testing/workspace.mjs'

const { db } = await testWorkspace({ sharedBoard: true })

test('the channel directory gives each readable channel the people who can be mentioned there', async () => {
  const { channelDirectory } = await import('./directory.ts')
  const { openChannel } = await import('./manage.ts')
  const { mentionable } = await import('../spaces/directory.ts')
  const { peopleIn } = await import('../mentions.ts')
  const viewer = { userId: await createMember(db, 'gino'), handle: 'gino', isAdmin: false }
  const colleague = await createMember(db, 'pia')
  const other = await createMember(db, 'leo')
  await openChannel(INTERNO, 'pubblico', { userId: other, isPrivate: false })
  const path = 'generale/0a1b2c3d'
  await registerChannel(db, { path, name: 'riservato' })
  await makePrivate(db, path, viewer.userId)
  await joinChannel(db, path, viewer.userId)
  await joinChannel(db, path, colleague)
  await openChannel(INTERNO, 'altrui', { userId: colleague, isPrivate: true })
  const session = await sessionOf(viewer)
  const directory = await channelDirectory(session)
  assert.equal(directory.viewer, 'gino')
  assert.deepEqual(directory.channels, [
    { name: 'generale', isPrivate: false, audience: 'Lo legge tutto il Team' },
    { name: 'pubblico', isPrivate: false, audience: 'Lo legge tutto il Team' },
    { name: 'riservato', isPrivate: true, audience: 'Privato · gino, pia' },
  ])
  assert.deepEqual(Object.keys(directory.private), ['riservato'])
  assert.deepEqual(directory.everyone, await mentionable(INTERNO))
  await Promise.all(
    session.access.channels.map(async (channel) => {
      assert.deepEqual(peopleIn(directory, channel.name), await mentionable(INTERNO, { channel }))
    })
  )
  assert.deepEqual(
    peopleIn(directory, 'riservato').people.map(({ handle }) => handle),
    ['gino', 'pia']
  )
  assert.ok(directory.everyone.people.some(({ handle }) => handle === 'leo'))
})
