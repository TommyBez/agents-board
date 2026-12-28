import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { createMember, registerChannel, testWorkspace, unregisterChannels } from '../testing/workspace.mjs'
import { collectPages } from './pages.ts'

const { team, db } = await testWorkspace({ sharedBoard: true })

test('a large workspace pages the inbox across channel grants and excludes unlisted channels', async () => {
  const { channelAccess } = await import('../channels/visibility.ts')
  const { workspaceInbox } = await import('../inbox/board.ts')
  const { ownSchedules } = await import('../messages/schedules.ts')
  const { readBoards, scopedBoard } = await import('./scope.ts')
  const handle = 'maria'
  const user = await createMember(db, handle)
  const channels = Array.from({ length: 180 }, (_, i) => `channel-with-an-index-${String(i).padStart(3, '0')}`)
  await Promise.all(
    channels.map(async (name) => {
      await registerChannel(db, { path: name, name })
    })
  )
  const access = await channelAccess(db, user, { organizationId: INTERNAL })
  const reader = team.as(handle)
  const sender = team.as('mario')
  const hidden = 'not-registered'
  const selected = [channels[0], channels.at(-1), hidden]
  assert.equal(readBoards(access, handle).length, 2)
  assert.throws(() => scopedBoard(access, handle), { code: 'channel_tree_too_large' })
  await Array.fromAsync(selected, async (channel) => {
    await reader.inbox.follow({ channel })
    await reader.schedule(channel, { text: 'Promemoria', in: '1d' })
  })
  const posted = await Array.fromAsync({ length: 12 }, async (_, i) => {
    const channel = selected[i % selected.length]
    const { id } = await sender.post(channel, { text: `Bozza ${i}`, noSync: true })
    return { id, channel }
  })
  const expected = posted.filter(({ channel }) => channel !== hidden).map(({ id }) => id)
  const visible = await ownSchedules(access, handle)
  assert.deepEqual(
    visible.map((row) => row.channel).toSorted((a, b) => a.localeCompare(b)),
    selected.slice(0, 2)
  )
  const olderPages = []
  const { items: unread } = await collectPages(
    async (before) => {
      const { items, older } = await workspaceInbox(handle, access, 'unread', 3, before)
      olderPages.push(Boolean(older))
      return { items, cursor: older }
    },
    { maxPages: 3 }
  )
  assert.deepEqual(olderPages, [true, true, false])
  assert.deepEqual(
    unread.map((row) => row.thread).toSorted((a, b) => a.localeCompare(b)),
    expected.toSorted((a, b) => a.localeCompare(b))
  )
  assert.deepEqual(
    unread.map((row) => row.at),
    unread
      .map((row) => row.at)
      .toSorted((a, b) => a.localeCompare(b))
      .toReversed()
  )
  await assert.rejects(workspaceInbox(handle, access, 'all', 3, 'stale'), { code: 'invalid_cursor' })
  await unregisterChannels(db, [selected[1]])
  const current = await workspaceInbox(handle, access, 'all', 20)
  assert.deepEqual(
    current.items.map((row) => row.first.channel),
    Array.from({ length: 4 }, () => selected[0])
  )
})
