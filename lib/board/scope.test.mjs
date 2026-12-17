import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMember, testWorkspace } from '../testing/workspace.mjs'

const { team, db } = await testWorkspace({ sharedBoard: true })

test('a large workspace pages the inbox across channel grants and excludes unlisted channels', async () => {
  const { channelAccess, INTERNAL_SCOPE, registerInternalChannels } = await import('../channels/visibility.ts')
  const { workspaceInbox } = await import('../inbox/board.ts')
  const { ownSchedules } = await import('../messages/schedules.ts')
  const { readBoards, scopedBoard } = await import('./scope.ts')
  const handle = 'maria'
  const user = await createMember(db, handle)
  const channels = Array.from({ length: 180 }, (_, i) => 'channel-with-an-index-' + String(i).padStart(3, '0'))
  await registerInternalChannels(db, channels)
  const access = await channelAccess(db, user, INTERNAL_SCOPE)
  const reader = team.as(handle)
  const sender = team.as('mario')
  const hidden = 'not-registered'
  const selected = [channels[0], channels.at(-1), hidden]
  assert.equal(readBoards(access, handle).length, 2)
  assert.throws(() => scopedBoard(access, handle), { code: 'channel_tree_too_large' })
  for (const channel of selected) {
    await reader.inbox.follow({ channel })
    await reader.schedule(channel, { text: 'Promemoria', in: '1d' })
  }
  const expected = []
  for (let i = 0; i < 12; i++) {
    const channel = selected[i % selected.length]
    const message = await sender.post(channel, { text: 'Bozza ' + i, noSync: true })
    if (channel !== hidden) expected.unshift(message.id)
  }
  const visible = await ownSchedules(access, handle)
  assert.deepEqual(visible.map((row) => row.channel).sort(), selected.slice(0, 2))
  const pages = []
  let before
  for (let page = 0; page < 3; page++) {
    const { items, older } = await workspaceInbox(handle, access, 'unread', 3, before)
    pages.push(...items)
    before = older
    assert.equal(Boolean(before), page < 2)
  }
  assert.deepEqual(pages.map((row) => row.thread).sort(), expected.sort())
  assert.deepEqual(pages.map((row) => row.at), pages.map((row) => row.at).sort().reverse())
  await assert.rejects(workspaceInbox(handle, access, 'all', 3, 'stale'), { code: 'invalid_cursor' })
  await db.query('delete from space_channel where path=$1', [selected[1]])
  const current = await workspaceInbox(handle, access, 'all', 20)
  assert.deepEqual(current.items.map((row) => row.first.channel), Array(4).fill(selected[0]))
})
