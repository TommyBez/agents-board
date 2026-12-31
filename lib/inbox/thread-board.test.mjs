import assert from 'node:assert/strict'
import { test } from 'node:test'

import { channelAccess } from '../channels/visibility.ts'
import { INTERNAL } from '../spaces/identity.ts'
import {
  createMember,
  INTERNAL_SPACE,
  joinChannel,
  leaveChannel,
  registerChannel,
  sessionOf,
  testWorkspace,
} from '../testing/workspace.mjs'

const { db, team } = await testWorkspace()
const newsroom = 'general/0a1b2c3d'
const archive = 'general/1a2b3c4d'
await registerChannel(db, { path: newsroom, name: 'newsroom' })
await registerChannel(db, { path: archive, name: 'archive' })

const person = async (handle) => ({ userId: await createMember(db, handle), handle })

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

test('threadNotifications distinguishes followed, inherited, muted and inaccessible threads', async () => {
  const { threadNotifications } = await import('./board.ts')
  const { openChannel } = await import('../channels/manage.ts')
  const reader = await person('rita')
  const owner = await person('olga')
  const { channel: secret } = await openChannel(INTERNAL_SPACE, 'secret', { userId: owner.userId, isPrivate: true })
  await joinChannel(db, secret.path, reader.userId)
  await change(reader, { action: 'follow', channel: newsroom })

  const inherited = await team.as('olga').post(newsroom, { text: 'From the channel', noSync: true })
  const followedInFollowed = await team.as('olga').post(newsroom, { text: 'Followed in the channel', noSync: true })
  const followedAlone = await team.as('olga').post(archive, { text: 'Followed outside the channel', noSync: true })
  const muted = await team.as('olga').post(archive, { text: 'Not followed', noSync: true })
  const hidden = await team.as('olga').post(secret.path, { text: 'Confidential', noSync: true })
  const reply = await team.as('olga').reply(followedAlone.id, { text: 'Reply', noSync: true })
  await change(reader, { action: 'follow', id: followedInFollowed.id })
  await change(reader, { action: 'follow', id: followedAlone.id })
  await change(reader, { action: 'follow', id: hidden.id })

  const before = await sessionOf(reader)
  assert.deepEqual(await threadNotifications(before, inherited.id), { state: 'inherited', channelFollowed: true })
  assert.deepEqual(await threadNotifications(before, followedInFollowed.id), { state: 'followed', channelFollowed: true })
  assert.deepEqual(await threadNotifications(before, followedAlone.id), { state: 'followed', channelFollowed: false })
  assert.deepEqual(await threadNotifications(before, reply.id), { state: 'followed', channelFollowed: false })
  assert.deepEqual(await threadNotifications(before, muted.id), { state: 'muted', channelFollowed: false })
  assert.deepEqual(await threadNotifications(before, hidden.id), { state: 'followed', channelFollowed: false })

  await change(reader, { action: 'unfollow', id: followedAlone.id })
  assert.deepEqual(await threadNotifications(before, followedAlone.id), { state: 'muted', channelFollowed: false })

  await leaveChannel(db, secret.path, reader.userId)
  assert.equal(await threadNotifications(await sessionOf(reader), hidden.id), null)
})

test('threadNotifications finds explicit thread follows beyond the first follows page', async () => {
  const { threadNotifications } = await import('./board.ts')
  const reader = await person('nina')
  await change(reader, { action: 'follow', channel: newsroom })
  const earliest = await team.as('piero').post(newsroom, { text: 'First followed', noSync: true })
  await change(reader, { action: 'follow', id: earliest.id })
  const ids = await Array.fromAsync({ length: 105 }, async (_, i) => {
    const post = await team.as('piero').post(newsroom, { text: `Followed ${i}`, noSync: true })
    await change(reader, { action: 'follow', id: post.id })
    return post.id
  })
  const unfollowed = await team.as('piero').post(newsroom, { text: 'Only from the channel', noSync: true })
  const session = await sessionOf(reader)
  assert.deepEqual(await threadNotifications(session, earliest.id), { state: 'followed', channelFollowed: true })
  assert.deepEqual(await threadNotifications(session, ids.at(-1)), { state: 'followed', channelFollowed: true })
  assert.deepEqual(await threadNotifications(session, unfollowed.id), { state: 'inherited', channelFollowed: true })
})
