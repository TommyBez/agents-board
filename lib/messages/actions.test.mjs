import assert from 'node:assert/strict'
import { test } from 'node:test'

import { actingAs } from '../testing/actions.mjs'
import { createPilot } from '../testing/spaces.mjs'
import { createMember, joinChannel, leaveChannel, testWorkspace, INTERNAL_SPACE } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace()

test('the reaction and the edit of a person never leave the channels they read', async (t) => {
  const { openChannel } = await import('../channels/manage.ts')
  const { editMessage, toggleReaction } = await import('./actions.ts')
  const { path: aurora } = await createPilot(db)
  const person = await createMember(db, 'ines')
  const { channel: hidden } = await openChannel(INTERNAL_SPACE, 'confidential', { userId: person, isPrivate: true })
  await joinChannel(db, hidden.path, 'user-admin')
  await team.as('giulia').post(aurora, 'Here I am')
  const mine = await team.as('ines').post('general', 'First draft')
  const secret = await team.as('ines').post(hidden.path, 'Just for us')
  const elsewhere = await team.as('admin').post(aurora, 'For the client')
  await leaveChannel(db, hidden.path, person)

  const space = INTERNAL_SPACE.path
  const as = t.mock.method(team, 'as')
  const edited = await actingAs(
    t,
    person,
    async () => await editMessage({ space, id: mine.id, revision: mine.revision, text: 'I hear @giulia' })
  )
  assert.deepEqual(edited, { ok: true })
  const reacted = await actingAs(t, person, async () => await toggleReaction({ space, id: mine.id, emoji: 'eyes', remove: false }))
  assert.deepEqual(reacted, { ok: true })
  await Array.fromAsync([secret, elsewhere], async ({ id, revision }) => {
    const reaction = await actingAs(t, person, async () => await toggleReaction({ space, id, emoji: 'eyes', remove: false }))
    assert.deepEqual(reaction, { ok: false, error: 'Message not found.' })
    const edit = await actingAs(t, person, async () => await editMessage({ space, id, revision, text: 'Other' }))
    assert.deepEqual(edit, { ok: false, error: 'Message unavailable.' })
  })
  assert.deepEqual(
    as.mock.calls.map(({ arguments: [profile, { can } = {}] }) => [profile, can && Object.keys(can)]),
    Array.from({ length: 2 }, () => ['ines', ['*', 'general']])
  )
  const { message } = await team.thread(mine.id)
  assert.equal(message.text, 'I hear @giulia')
  assert.equal(message.reactions.eyes.length, 1)
  const { items } = await team.as('giulia').inbox.items({ limit: 50 })
  assert.deepEqual(items, [])
})
