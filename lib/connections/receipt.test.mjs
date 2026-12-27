import assert from 'node:assert/strict'

import { bothPlaces, everywhereIn } from '../testing/places.mjs'
import { connectIn } from '../testing/spaces.mjs'
import { expireDeliveryCheck } from '../testing/time.mjs'
import { testWorkspace } from '../testing/workspace.mjs'

const { db } = await testWorkspace({ sharedBoard: true, channels: ['bozze'] })
const { beginCheck } = await import('./receipt.ts')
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

const pending = async (call, as) => {
  const { deliveryCheck } = await call('whoami', { as })
  return deliveryCheck?.checkId
}

everywhere('one check confirms the connection, whichever name answers', async ({ space, creator }) => {
  const first = await connectIn(db, space, creator, 'collaudo')
  const other = await connectIn(db, space, creator, 'altra-app')
  assert.equal(await beginCheck(creator.userId, first.clientId), true)
  const checkId = await pending(first.call, 'collaudo')
  assert.ok(checkId)
  assert.equal(await pending(first.call, 'secondo-nome'), checkId)
  assert.equal(await pending(other.call, 'altra-app'), undefined)
  const { error } = await other.call('confirm_receipt', { checkId })
  assert.equal(error.code, 'invalid_request')
  const { confirmed } = await first.call('confirm_receipt', { as: 'secondo-nome', checkId })
  assert.equal(confirmed, true)
  assert.equal(await pending(first.call, 'collaudo'), undefined)

  assert.equal(await beginCheck(creator.userId, first.clientId), true)
  const second = await pending(first.call, 'collaudo')
  assert.notEqual(second, checkId)
  await expireDeliveryCheck(db, first.clientId)
  const { error: expired } = await first.call('confirm_receipt', { checkId: second })
  assert.equal(expired.code, 'invalid_request')
})
