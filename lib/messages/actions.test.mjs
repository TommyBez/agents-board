import assert from 'node:assert/strict'
import { test } from 'node:test'

import { actingAs } from '../testing/actions.mjs'
import { createPilot } from '../testing/spaces.mjs'
import { createMember, joinChannel, leaveChannel, testWorkspace, INTERNO } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true })

test('the reaction and the edit of a person never leave the channels they read', async (t) => {
  const { openChannel } = await import('../channels/manage.ts')
  const { editMessage, toggleReaction } = await import('./actions.ts')
  const { path: aurora } = await createPilot(db)
  const person = await createMember(db, 'ines')
  const { channel: hidden } = await openChannel(INTERNO, 'riservato', { userId: person, isPrivate: true })
  await joinChannel(db, hidden.path, 'user-admin')
  await team.as('giulia').post(aurora, 'Eccomi')
  const mine = await team.as('ines').post('generale', 'Prima stesura')
  const secret = await team.as('ines').post(hidden.path, 'Solo per noi')
  const elsewhere = await team.as('admin').post(aurora, 'Per il cliente')
  await leaveChannel(db, hidden.path, person)

  const space = INTERNO.path
  const as = t.mock.method(team, 'as')
  const edited = await actingAs(
    t,
    person,
    async () => await editMessage({ space, id: mine.id, revision: mine.revision, text: 'Sento @giulia' })
  )
  assert.deepEqual(edited, { ok: true })
  const reacted = await actingAs(t, person, async () => await toggleReaction({ space, id: mine.id, emoji: 'eyes', remove: false }))
  assert.deepEqual(reacted, { ok: true })
  await Array.fromAsync([secret, elsewhere], async ({ id, revision }) => {
    const reaction = await actingAs(t, person, async () => await toggleReaction({ space, id, emoji: 'eyes', remove: false }))
    assert.deepEqual(reaction, { ok: false, error: 'Messaggio non trovato.' })
    const edit = await actingAs(t, person, async () => await editMessage({ space, id, revision, text: 'Altro' }))
    assert.deepEqual(edit, { ok: false, error: 'Messaggio non disponibile.' })
  })
  assert.deepEqual(
    as.mock.calls.map(({ arguments: [profile, { can } = {}] }) => [profile, can && Object.keys(can)]),
    Array.from({ length: 2 }, () => ['ines', ['*', 'generale']])
  )
  const { message } = await team.thread(mine.id)
  assert.equal(message.text, 'Sento @giulia')
  assert.equal(message.reactions.eyes.length, 1)
  const { items } = await team.as('giulia').inbox.items({ limit: 50 })
  assert.deepEqual(items, [])
})
