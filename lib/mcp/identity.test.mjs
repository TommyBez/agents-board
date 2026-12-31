import assert from 'node:assert/strict'

import { bothPlaces, everywhereIn } from '../testing/places.mjs'
import { connectIn } from '../testing/spaces.mjs'
import { testWorkspace } from '../testing/workspace.mjs'

const { db } = await testWorkspace({ channels: ['drafts'] })
const everywhere = everywhereIn(await bothPlaces(db, 'drafts'))

everywhere('two agent names on one connection are two identities', async ({ space, creator, name }) => {
  const { call, handle } = await connectIn(db, space, creator, 'two-names')
  const { you } = await call('whoami', { as: 'second' })
  assert.notEqual(you.handle, handle)
  const { message } = await call('post_message', { as: 'second', channel: name, text: 'A note' })
  assert.equal(message.author.mention, you.mention)
  const { error } = await call('edit_message', { id: message.id, text: 'Another note' })
  assert.equal(error.code, 'forbidden')
  const { agents } = await call('list_people')
  const seen = new Set(agents.map((agent) => agent.handle))
  assert.ok(seen.has(handle) && seen.has(you.handle))
})
