import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pages } from '../board/pages.ts'
import { channelAccess } from '../channels/visibility.ts'
import { INTERNAL } from '../spaces/identity.ts'
import { createPilot } from '../testing/spaces.mjs'
import { createMember, joinChannel, leaveChannel, registerChannel, sessionOf, testWorkspace, INTERNO } from '../testing/workspace.mjs'
import { INBOX_PAGE } from './model.ts'

const { db, team } = await testWorkspace({ sharedBoard: true })
const redazione = 'generale/0a1b2c3d'
const archivio = 'generale/1a2b3c4d'
await registerChannel(db, { path: redazione, name: 'redazione' })
await registerChannel(db, { path: archivio, name: 'archivio' })

const person = async (handle) => ({ userId: await createMember(db, handle), handle })

const nameAt = (i) => `practice-archive-client-${i}`
const pathAt = (i) => `generale/${String(i).padStart(8, '0')}`

const channelOf = async (id) => {
  const { message } = await team.thread(id)
  return message.channel
}

const change = async (member, input) => {
  const { changeInbox } = await import('./board.ts')
  const { scopedBoard } = await import('../board/scope.ts')
  const access = await channelAccess(db, member.userId, { organizationId: INTERNAL })
  const channel = input.channel ?? (await channelOf(input.id))
  assert.deepEqual(await changeInbox(scopedBoard(access, member.handle, false, channel), input), { ok: true })
}

test('inbox rows paginate progressively beyond 120 items, newest first, until the end', async () => {
  const { inboxRows, unreadSummary } = await import('./board.ts')
  const reader = await person('lia')
  await change(reader, { action: 'follow', channel: redazione })
  const total = 125
  const posted = await Array.fromAsync(
    { length: total },
    async (_, i) => await team.as('piero').post(redazione, { text: `Bozza ${i}`, noSync: true })
  )
  const newestFirst = posted.toReversed()
  const session = await sessionOf(reader)
  const collected = []
  const sizes = []
  for await (const page of pages(async (before) => {
    const result = await inboxRows(session, 'all', { before })
    return { items: result.items, cursor: result.next }
  })) {
    sizes.push(page.items.length)
    collected.push(...page.items)
  }
  assert.deepEqual(sizes, [INBOX_PAGE, INBOX_PAGE, INBOX_PAGE, total - INBOX_PAGE * 3])
  assert.deepEqual(
    collected.map(({ thread }) => thread),
    newestFirst.map(({ id }) => id)
  )
  assert.equal(collected[0].first.text, `Bozza ${total - 1}`)
  assert.equal(collected[0].first.channel, 'redazione')
  assert.equal(collected[0].first.author.handle, 'piero')
  assert.deepEqual(await unreadSummary(session), {
    count: INBOX_PAGE,
    more: true,
    channels: ['redazione'],
    ids: newestFirst.slice(0, INBOX_PAGE).map(({ id }) => id),
  })
})

test('the unread summary counts the first unread page and names its channels and items', async () => {
  const { inboxRows, unreadSummary } = await import('./board.ts')
  const reader = await person('ada')
  await change(reader, { action: 'follow', channel: redazione })
  await change(reader, { action: 'follow', channel: archivio })
  const read = await team.as('piero').post(redazione, { text: 'Già letto', noSync: true })
  const unseen = await team.as('piero').post(archivio, { text: 'Da leggere', noSync: true })
  await change(reader, { action: 'read', id: read.id })
  const session = await sessionOf(reader)
  assert.deepEqual(await unreadSummary(session), { count: 1, more: false, channels: ['archivio'], ids: [unseen.id] })
  const unread = await inboxRows(session, 'unread')
  assert.deepEqual(
    unread.items.map(({ first }) => first.text),
    ['Da leggere']
  )
})

test('followed channels and threads leave out what the reader can no longer open', async () => {
  const { followedChannels, threadNotifications } = await import('./board.ts')
  const { openChannel } = await import('../channels/manage.ts')
  const reader = await person('rita')
  const owner = await person('olga')
  const { channel: secret } = await openChannel(INTERNO, 'segreto', { userId: owner.userId, isPrivate: true })
  await joinChannel(db, secret.path, reader.userId)
  await change(reader, { action: 'follow', channel: redazione })
  await change(reader, { action: 'follow', channel: secret.path })
  const inherited = await team.as('olga').post(redazione, { text: 'Dal canale', noSync: true })
  const followed = await team.as('olga').post(archivio, { text: 'Seguito', noSync: true })
  const other = await team.as('olga').post(archivio, { text: 'Non seguito', noSync: true })
  const hidden = await team.as('olga').post(secret.path, { text: 'Riservato', noSync: true })
  const reply = await team.as('olga').reply(followed.id, { text: 'Risposta', noSync: true })
  await change(reader, { action: 'follow', id: followed.id })
  await change(reader, { action: 'follow', id: hidden.id })
  const before = await sessionOf(reader)
  const readable = await followedChannels(before)
  assert.deepEqual(readable.toSorted(), ['redazione', 'segreto'])
  assert.deepEqual(await threadNotifications(before, hidden.id), { state: 'followed', channelFollowed: true })
  assert.deepEqual(await threadNotifications(before, inherited.id), { state: 'inherited', channelFollowed: true })
  await leaveChannel(db, secret.path, reader.userId)
  assert.deepEqual(await followedChannels(before), ['redazione'])
  const after = await sessionOf(reader)
  assert.deepEqual(await threadNotifications(after, followed.id), { state: 'followed', channelFollowed: false })
  assert.deepEqual(await threadNotifications(after, reply.id), { state: 'followed', channelFollowed: false })
  assert.deepEqual(await threadNotifications(after, other.id), { state: 'muted', channelFollowed: false })
  assert.equal(await threadNotifications(after, hidden.id), null)
})

test('inbox reads merge every Board grant when the channels do not fit in one', async () => {
  const { followedChannels, inboxRows, markAllRead, threadNotifications, unreadSummary } = await import('./board.ts')
  const { readBoards } = await import('../board/scope.ts')
  const reader = await person('eva')
  await Promise.all(
    Array.from({ length: 180 }, async (_, i) => {
      await registerChannel(db, { path: pathAt(i), name: nameAt(i) })
    })
  )
  const session = await sessionOf(reader)
  assert.ok(readBoards(session.access, reader.handle).length > 1)
  await change(reader, { action: 'follow', channel: redazione })
  await change(reader, { action: 'follow', channel: pathAt(179) })
  const near = await team.as('piero').post(redazione, { text: 'Vicino', noSync: true })
  const distant = await team.as('piero').post(pathAt(179), { text: 'Lontano', noSync: true })
  await change(reader, { action: 'follow', id: distant.id })
  const rows = await inboxRows(session, 'all')
  assert.deepEqual(
    rows.items.map(({ thread }) => thread),
    [distant.id, near.id]
  )
  assert.equal(rows.next, null)
  assert.deepEqual(await unreadSummary(session), {
    count: 2,
    more: false,
    channels: [nameAt(179), 'redazione'],
    ids: [distant.id, near.id],
  })
  const channels = await followedChannels(session)
  assert.deepEqual(channels.toSorted(), [nameAt(179), 'redazione'])
  assert.deepEqual(await threadNotifications(session, distant.id), { state: 'followed', channelFollowed: true })
  assert.equal(await markAllRead(session), 2)
  assert.deepEqual(await unreadSummary(session), { count: 0, more: false, channels: [], ids: [] })
})

test('markAllRead and unreadSummary stay scoped to the space and respect channel permissions and preview mode', async () => {
  const { markAllRead, unreadSummary } = await import('./board.ts')
  const { openChannel } = await import('../channels/manage.ts')
  const { publicOnly } = await import('../channels/visibility.ts')
  const { space, studio, customer, path } = await createPilot(db, 'Vela', 'vera', 'vito')
  const { channel: secret } = await openChannel(space, 'riservato', { userId: studio.userId, isPrivate: true })
  const internoSession = await sessionOf(studio)
  const velaSession = await sessionOf(studio, path)
  await team.as(studio.handle).inbox.follow({ channel: redazione })
  await team.as(studio.handle).inbox.follow({ channel: path })
  await team.as(studio.handle).inbox.follow({ channel: secret.path })
  await team.as('piero').post(redazione, { text: 'Interno non letto', noSync: true })
  await team.as(customer.handle).post(path, { text: 'Vela pubblico', noSync: true })
  await team.as('piero').post(secret.path, { text: 'Vela privato', noSync: true })

  const previewSession = { ...velaSession, preview: true, access: publicOnly(velaSession.access) }
  assert.deepEqual(await unreadSummary(previewSession), { count: 0, more: false, channels: [], ids: [] })
  assert.equal(await markAllRead(previewSession), 0)

  const beforeVela = await unreadSummary(velaSession)
  const beforeInterno = await unreadSummary(internoSession)
  assert.equal(beforeVela.count, 2)
  assert.equal(beforeInterno.count, 1)

  await leaveChannel(db, secret.path, studio.userId)
  const afterLeave = await sessionOf(studio, path)
  const leaveSummary = await unreadSummary(afterLeave)
  assert.equal(leaveSummary.count, 1)
  assert.equal(await markAllRead(afterLeave), 1)
  assert.deepEqual(await unreadSummary(afterLeave), { count: 0, more: false, channels: [], ids: [] })
  const internoAfter = await unreadSummary(internoSession)
  assert.equal(internoAfter.count, 1)

  await joinChannel(db, secret.path, studio.userId)
  const rejoined = await sessionOf(studio, path)
  const rejoinedSummary = await unreadSummary(rejoined)
  assert.equal(rejoinedSummary.count, 1)
})
