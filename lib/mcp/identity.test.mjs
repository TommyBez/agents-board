import assert from 'node:assert/strict'

import { bothPlaces, everywhereIn } from '../testing/places.mjs'
import { connectIn } from '../testing/spaces.mjs'
import { testWorkspace } from '../testing/workspace.mjs'

const { db } = await testWorkspace({ sharedBoard: true, channels: ['bozze'] })
const everywhere = everywhereIn(await bothPlaces(db, 'bozze'))

everywhere('two agent names on one connection are two identities', async ({ space, creator, name }) => {
  const { call, handle } = await connectIn(db, space, creator, 'due-nomi')
  const { you } = await call('whoami', { as: 'secondo' })
  assert.notEqual(you.handle, handle)
  const { message } = await call('post_message', { as: 'secondo', channel: name, text: 'Una nota' })
  assert.equal(message.author.mention, you.mention)
  const { error } = await call('edit_message', { id: message.id, text: 'Un’altra nota' })
  assert.equal(error.code, 'forbidden')
  const { agents } = await call('list_people')
  const seen = new Set(agents.map((agent) => agent.handle))
  assert.ok(seen.has(handle) && seen.has(you.handle))
})
