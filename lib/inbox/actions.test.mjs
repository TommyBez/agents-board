import assert from 'node:assert/strict'
import { test } from 'node:test'

import { actingAs } from '../testing/actions.mjs'
import { createMember, INTERNO, registerChannel, sessionOf, testWorkspace } from '../testing/workspace.mjs'

const { db } = await testWorkspace({ sharedBoard: true })

test('a person follows a channel by its name, and only one they can read', async (t) => {
  const { updateInbox } = await import('./actions.ts')
  const { followedChannels } = await import('./board.ts')
  await registerChannel(db, { path: 'generale/0a1b2c3d', name: 'testi' })
  const reader = { userId: await createMember(db, 'lia'), handle: 'lia' }
  const change = async (input) => await actingAs(t, reader.userId, async () => await updateInbox({ space: INTERNO.path, ...input }))
  assert.deepEqual(await change({ action: 'follow', channel: 'testi' }), { ok: true })
  assert.deepEqual(await followedChannels(await sessionOf(reader)), ['testi'])
  assert.deepEqual(await change({ action: 'follow', channel: 'altrove' }), { ok: false, error: 'Canale non disponibile.' })
  assert.deepEqual(await change({ action: 'unfollow', channel: 'testi' }), { ok: true })
  assert.deepEqual(await followedChannels(await sessionOf(reader)), [])
})
