import assert from 'node:assert/strict'
import { test } from 'node:test'

import { registerInternalChannels } from '../channels/visibility.ts'
import { pluck } from '../testing/pluck.mjs'
import { MANY_CHANNELS, testWorkspace, unregisterChannels } from '../testing/workspace.mjs'
import { collectPages } from './pages.ts'

const { team, db, person, accessOf } = await testWorkspace({ sharedBoard: true })
const { workspaceInbox } = await import('../inbox/board.ts')
const { ownSchedules } = await import('../messages/schedules.ts')
const { readBoards, scopedBoard } = await import('./scope.ts')

test('a large workspace pages the inbox across channel grants and excludes unlisted channels', async () => {
  const handle = 'maria'
  const member = await person(handle)
  await registerInternalChannels(db, MANY_CHANNELS)
  const access = await accessOf(member)
  const reader = team.as(handle)
  const sender = team.as('mario')
  const hidden = 'not-registered'
  const [kept] = MANY_CHANNELS
  const selected = [kept, MANY_CHANNELS.at(-1), hidden]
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
  assert.deepEqual(pluck(visible, 'channel').toSorted(), selected.slice(0, 2))
  const olderPages = []
  const { items: unread } = await collectPages(
    async (before) => {
      const page = await workspaceInbox(handle, access, 'unread', 3, before)
      olderPages.push(Boolean(page.next))
      return page
    },
    { maxPages: 3 }
  )
  assert.deepEqual(olderPages, [true, true, false])
  assert.deepEqual(pluck(unread, 'thread').toSorted(), expected.toSorted())
  const times = pluck(unread, 'at')
  assert.deepEqual(times, times.toSorted().toReversed())
  await assert.rejects(workspaceInbox(handle, access, 'all', 3, 'stale'), { code: 'invalid_cursor' })
  await unregisterChannels(db, [selected[1]])
  const current = await workspaceInbox(handle, access, 'all', 20)
  assert.deepEqual(pluck(pluck(current.items, 'first'), 'channel'), [kept, kept, kept, kept])
})
