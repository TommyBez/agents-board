import assert from 'node:assert/strict'
import { test } from 'node:test'

import { registerInternalChannels } from '../channels/visibility.ts'
import { pluck } from '../testing/pluck.mjs'
import { joinChannel, leaveChannel, MANY_CHANNELS, testWorkspace } from '../testing/workspace.mjs'
import { INBOX_LIMIT } from './model.ts'

const { db, team, rootOf, person, accessOf } = await testWorkspace({ channels: ['redazione', 'archivio'], sharedBoard: true })
const { readBoards, scopedBoard } = await import('../board/scope.ts')
const { openChannel } = await import('../channels/directory.ts')
const { changeInbox, followedChannels, inboxRows, threadFollowed, unreadSummary } = await import('./board.ts')

const change = async (member, input) => {
  const { channel } = input.channel ? input : await rootOf(input.id)
  const board = scopedBoard(await accessOf(member), member.handle, false, channel)
  assert.deepEqual(await changeInbox(board, input), { ok: true })
}

test('inbox rows read Board pages up to the cap, newest first, and say when there are more', async () => {
  const reader = await person('lia')
  await change(reader, { action: 'follow', channel: 'redazione' })
  const posted = await Array.fromAsync(
    { length: INBOX_LIMIT + 1 },
    async (_, i) => await team.as('piero').post('redazione', { text: `Bozza ${i}`, noSync: true })
  )
  const newestFirst = pluck(posted, 'id').toReversed()
  const access = await accessOf(reader)
  const all = await inboxRows(reader, access, 'all')
  assert.deepEqual(pluck(all.items, 'thread'), newestFirst.slice(0, INBOX_LIMIT))
  assert.equal(all.more, true)
  assert.partialDeepStrictEqual(all.items[0].first, { text: `Bozza ${INBOX_LIMIT}`, author: { handle: 'piero' } })
  const ids = newestFirst.slice(0, 40)
  assert.deepEqual(await unreadSummary(reader, access), { count: 40, more: true, channels: ['redazione'], ids })
})

test('the unread summary counts the first unread page and names its channels and items', async () => {
  const reader = await person('ada')
  await change(reader, { action: 'follow', channel: 'redazione' })
  await change(reader, { action: 'follow', channel: 'archivio' })
  const read = await team.as('piero').post('redazione', { text: 'Già letto', noSync: true })
  const unseen = await team.as('piero').post('archivio', { text: 'Da leggere', noSync: true })
  await change(reader, { action: 'read', id: read.id })
  const access = await accessOf(reader)
  assert.deepEqual(await unreadSummary(reader, access), { count: 1, more: false, channels: ['archivio'], ids: [unseen.id] })
  const { items } = await inboxRows(reader, access, 'unread')
  assert.deepEqual(pluck(pluck(items, 'first'), 'text'), ['Da leggere'])
})

test('followed channels and threads leave out what the reader can no longer open', async () => {
  const reader = await person('rita')
  const owner = await person('olga')
  await openChannel(team.as(owner.handle), 'segreto', owner.userId, true)
  await joinChannel(db, 'segreto', reader.userId)
  await change(reader, { action: 'follow', channel: 'redazione' })
  await change(reader, { action: 'follow', channel: 'segreto' })
  const followed = await team.as('olga').post('archivio', { text: 'Seguito', noSync: true })
  const other = await team.as('olga').post('archivio', { text: 'Non seguito', noSync: true })
  const hidden = await team.as('olga').post('segreto', { text: 'Riservato', noSync: true })
  const reply = await team.as('olga').reply(followed.id, { text: 'Risposta', noSync: true })
  await change(reader, { action: 'follow', id: followed.id })
  await change(reader, { action: 'follow', id: hidden.id })
  const before = await accessOf(reader)
  const readable = await followedChannels(reader.handle, before)
  assert.deepEqual(readable.toSorted(), ['redazione', 'segreto'])
  assert.equal(await threadFollowed(reader, before, hidden.id), true)
  await leaveChannel(db, 'segreto', reader.userId)
  assert.deepEqual(await followedChannels(reader.handle, before), ['redazione'])
  const access = await accessOf(reader)
  assert.equal(await threadFollowed(reader, access, followed.id), true)
  assert.equal(await threadFollowed(reader, access, reply.id), true)
  assert.equal(await threadFollowed(reader, access, other.id), false)
  assert.equal(await threadFollowed(reader, access, hidden.id), null)
})

test('inbox reads merge every Board grant when the channels do not fit in one', async () => {
  const reader = await person('eva')
  const far = MANY_CHANNELS.at(-1)
  await registerInternalChannels(db, MANY_CHANNELS)
  const access = await accessOf(reader)
  assert.ok(readBoards(access, reader.handle).length > 1)
  await change(reader, { action: 'follow', channel: 'redazione' })
  await change(reader, { action: 'follow', channel: far })
  const near = await team.as('piero').post('redazione', { text: 'Vicino', noSync: true })
  const distant = await team.as('piero').post(far, { text: 'Lontano', noSync: true })
  await change(reader, { action: 'follow', id: distant.id })
  const rows = await inboxRows(reader, access, 'all')
  assert.deepEqual(pluck(rows.items, 'thread'), [distant.id, near.id])
  assert.equal(rows.more, false)
  assert.deepEqual(await unreadSummary(reader, access), { count: 2, more: false, channels: [far, 'redazione'], ids: [distant.id, near.id] })
  const channels = await followedChannels(reader.handle, access)
  assert.deepEqual(channels.toSorted(), [far, 'redazione'])
  assert.equal(await threadFollowed(reader, access, distant.id), true)
})
