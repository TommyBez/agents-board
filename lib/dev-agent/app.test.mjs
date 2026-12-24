import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createPilot } from '../testing/spaces.mjs'
import { registerChannel, sessionOf, testWorkspace } from '../testing/workspace.mjs'
import { openDispatches } from './records.ts'

const { db } = await testWorkspace()
const { postMessage } = await import('../messages/send.ts')

const mention = async (session, id) => {
  await postMessage(session, { channel: 'testi' }, { id, text: '@dev correggi la bozza', files: [] })
  const dispatches = await openDispatches(db, { limit: 10 })
  return dispatches.length
}

test('an administrator’s mention in a client space does not start Dev', async () => {
  const { studio, space, path } = await createPilot(db)
  await registerChannel(db, { path: 'generale/0a1b2c3d', name: 'testi' })
  await registerChannel(db, { path: `${path}/1a2b3c4d`, name: 'testi', spaceId: space.id })
  assert.equal(await mention(await sessionOf(studio, path), 'aurora'), 0)
  assert.equal(await mention(await sessionOf(studio), 'interno'), 1)
})
