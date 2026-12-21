import assert from 'node:assert/strict'
import { test } from 'node:test'

import { channelAccess, INTERNAL_SCOPE, registerInternalChannels } from '../channels/visibility.ts'
import { createMember, joinChannel, leaveChannel, testWorkspace } from '../testing/workspace.mjs'
import { INBOX_LIMIT } from './model.ts'

const { db, team } = await testWorkspace({ channels: ['redazione', 'archivio'], sharedBoard: true })

const person = async (handle) => ({ userId: await createMember(db, handle), handle, isAdmin: false })

const channelOf = async (id) => {
  const { message } = await team.thread(id)
  return message.channel
}

const change = async (member, input) => {
  const { changeInbox } = await import('./board.ts')
  const { scopedBoard } = await import('../board/scope.ts')
  const access = await channelAccess(db, member.userId, INTERNAL_SCOPE)
  const channel = input.channel ?? (await channelOf(input.id))
  assert.deepEqual(await changeInbox(scopedBoard(access, member.handle, false, channel), input), { ok: true })
}

test('inbox rows read Board pages up to the cap, newest first, and say when there are more', async () => {
  const { inboxRows, unreadSummary } = await import('./board.ts')
  const reader = await person('lia')
  await change(reader, { action: 'follow', channel: 'redazione' })
  const posted = await Array.fromAsync(
    { length: INBOX_LIMIT + 1 },
    async (_, i) => await team.as('piero').post('redazione', { text: `Bozza ${i}`, noSync: true })
  )
  const newestFirst = posted.toReversed()
  const access = await channelAccess(db, reader.userId, INTERNAL_SCOPE)
  const all = await inboxRows(reader, access, 'all')
  assert.deepEqual(
    all.items.map(({ thread }) => thread),
    newestFirst.slice(0, INBOX_LIMIT).map(({ id }) => id)
  )
  assert.equal(all.more, true)
  assert.equal(all.items[0].first.text, `Bozza ${INBOX_LIMIT}`)
  assert.equal(all.items[0].first.author.handle, 'piero')
  assert.deepEqual(await unreadSummary(reader, access), {
    count: 40,
    more: true,
    channels: ['redazione'],
    ids: newestFirst.slice(0, 40).map(({ id }) => id),
  })
})

test('the unread summary counts the first unread page and names its channels and items', async () => {
  const { inboxRows, unreadSummary } = await import('./board.ts')
  const reader = await person('ada')
  await change(reader, { action: 'follow', channel: 'redazione' })
  await change(reader, { action: 'follow', channel: 'archivio' })
  const read = await team.as('piero').post('redazione', { text: 'Già letto', noSync: true })
  const unseen = await team.as('piero').post('archivio', { text: 'Da leggere', noSync: true })
  await change(reader, { action: 'read', id: read.id })
  const access = await channelAccess(db, reader.userId, INTERNAL_SCOPE)
  assert.deepEqual(await unreadSummary(reader, access), { count: 1, more: false, channels: ['archivio'], ids: [unseen.id] })
  const unread = await inboxRows(reader, access, 'unread')
  assert.deepEqual(
    unread.items.map(({ first }) => first.text),
    ['Da leggere']
  )
})

test('followed channels and threads leave out what the reader can no longer open', async () => {
  const { followedChannels, threadFollowed } = await import('./board.ts')
  const { openChannel } = await import('../channels/directory.ts')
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
  const before = await channelAccess(db, reader.userId, INTERNAL_SCOPE)
  const readable = await followedChannels(reader.handle, before)
  assert.deepEqual(readable.toSorted(), ['redazione', 'segreto'])
  assert.equal(await threadFollowed(reader, before, hidden.id), true)
  await leaveChannel(db, 'segreto', reader.userId)
  assert.deepEqual(await followedChannels(reader.handle, before), ['redazione'])
  const access = await channelAccess(db, reader.userId, INTERNAL_SCOPE)
  assert.equal(await threadFollowed(reader, access, followed.id), true)
  assert.equal(await threadFollowed(reader, access, reply.id), true)
  assert.equal(await threadFollowed(reader, access, other.id), false)
  assert.equal(await threadFollowed(reader, access, hidden.id), null)
})

test('inbox reads merge every Board grant when the channels do not fit in one', async () => {
  const { followedChannels, inboxRows, threadFollowed, unreadSummary } = await import('./board.ts')
  const { readBoards } = await import('../board/scope.ts')
  const reader = await person('eva')
  const far = 'practice-archive-client-179'
  await registerInternalChannels(
    db,
    Array.from({ length: 180 }, (_, i) => `practice-archive-client-${i}`)
  )
  const access = await channelAccess(db, reader.userId, INTERNAL_SCOPE)
  assert.ok(readBoards(access, reader.handle).length > 1)
  await change(reader, { action: 'follow', channel: 'redazione' })
  await change(reader, { action: 'follow', channel: far })
  const near = await team.as('piero').post('redazione', { text: 'Vicino', noSync: true })
  const distant = await team.as('piero').post(far, { text: 'Lontano', noSync: true })
  await change(reader, { action: 'follow', id: distant.id })
  const rows = await inboxRows(reader, access, 'all')
  assert.deepEqual(
    rows.items.map(({ thread }) => thread),
    [distant.id, near.id]
  )
  assert.equal(rows.more, false)
  assert.deepEqual(await unreadSummary(reader, access), { count: 2, more: false, channels: [far, 'redazione'], ids: [distant.id, near.id] })
  const channels = await followedChannels(reader.handle, access)
  assert.deepEqual(channels.toSorted(), [far, 'redazione'])
  assert.equal(await threadFollowed(reader, access, distant.id), true)
})
