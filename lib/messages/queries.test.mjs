import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pluck } from '../testing/pluck.mjs'
import { testWorkspace } from '../testing/workspace.mjs'

const { team, person, accessOf } = await testWorkspace({ channels: ['cantiere', 'archivio'], sharedBoard: true })
const { readThread, threadPage } = await import('./queries.ts')

const reader = async (handle) => {
  const member = await person(handle)
  return { member, access: await accessOf(member) }
}

const thread = async (count) => {
  const root = await team.as('piero').post('cantiere', { text: 'Avvio', noSync: true })
  const replies = await Array.fromAsync(
    { length: count },
    async (_, i) => await team.as('piero').reply(root.id, { text: `Risposta ${i}`, noSync: true })
  )
  return { root, replies }
}

test('a thread shows its newest replies and loads the whole thread when the target is earlier', async () => {
  const { member, access } = await reader('vera')
  const { root, replies } = await thread(85)
  const latest = await readThread(root.id, member, access)
  assert.deepEqual(pluck(latest.replies, 'text'), pluck(replies.slice(-80), 'text'))
  assert.partialDeepStrictEqual(latest, { root: { id: root.id }, earlier: true, truncated: false })
  const near = await readThread(replies.at(-1).id, member, access)
  assert.equal(near.replies.length, 80)
  assert.equal(near.root.id, root.id)
  for (const whole of [
    await readThread(root.id, member, access, { all: true }),
    await readThread(replies[2].id, member, access),
    await readThread(root.id, member, access, { reveal: replies[3].id }),
  ]) {
    assert.deepEqual(pluck(whole.replies, 'text'), pluck(replies, 'text'))
    assert.partialDeepStrictEqual(whole, { earlier: false, truncated: false })
  }
  const short = await thread(3)
  const small = await readThread(short.root.id, member, access, { reveal: short.replies[0].id })
  assert.deepEqual(pluck(small.replies, 'text'), pluck(short.replies, 'text'))
  assert.equal(small.earlier, false)
})

test('a very long thread stops at the reply cap and says it is truncated', async () => {
  const { member, access } = await reader('ugo')
  const { root, replies } = await thread(2001)
  const whole = await readThread(root.id, member, access, { all: true })
  assert.equal(whole.replies.length, 2000)
  assert.equal(whole.replies.at(-1).text, replies[1999].text)
  assert.equal(whole.truncated, true)
})

test('a thread names authors with a profile and falls back to the handle for the others', async () => {
  const { member, access } = await reader('lia')
  await person('nina')
  const root = await team.as('nina').post('cantiere', { text: 'Chi c’è?', noSync: true })
  await team.as('sconosciuto').reply(root.id, { text: 'Io', noSync: true })
  const read = await readThread(root.id, member, access)
  assert.deepEqual(read.root.author, { handle: 'nina', name: 'nina Test', kind: 'human', listed: true })
  assert.deepEqual(read.replies[0].author, { handle: 'sconosciuto', name: '@sconosciuto', kind: 'human', listed: false })
})

test('a channel feed reads as many pages of threads as asked and says when older ones remain', async () => {
  const member = await person('teo')
  const posted = await Array.fromAsync(
    { length: 120 },
    async (_, i) => await team.as('piero').post('archivio', { text: `Nota ${i}`, noSync: true })
  )
  const newest = await threadPage('archivio', member)
  assert.equal(newest.items.length, 50)
  assert.ok(newest.next)
  const deeper = await threadPage('archivio', member, 2)
  assert.equal(deeper.items.length, 100)
  assert.ok(deeper.next)
  assert.equal(new Set(deeper.items.map(({ root }) => root.id)).size, 100)
  const whole = await threadPage('archivio', member, 5)
  assert.equal(whole.items.length, 120)
  assert.equal(whole.next, null)
  assert.deepEqual(new Set(whole.items.map(({ root }) => root.id)), new Set(posted.map(({ id }) => id)))
})
