import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMember, testWorkspace } from '../testing/workspace.mjs'

const { team, db, skip } = await testWorkspace({ sharedBoard: true })

test('Board allows explicit channel grants, two scoped profiles and an idempotent native assignment', { skip }, async () => {
  const channel = 's-aurora-r'
  const other = 's-second-r'
  const can = { '*': [], [channel]: ['read', 'post', 'react', 'label'] }
  const delegate = team.as('atlante', { can })
  const reviewer = team.as('revisione', { can })
  const reader = team.as('ospite', { can: { '*': [], [channel]: ['read'] } })
  const note = await reviewer.post(channel, { text: 'Example draft', noSync: true })
  const outsider = team.as('other')
  const hidden = await outsider.post(other, { text: 'Different client', noSync: true })
  const internal = await team.as('internal').post('generale', { text: 'Internal only' })

  assert.deepEqual(
    (await delegate.channels()).channels.map((row) => row.path),
    [channel],
  )
  assert.equal((await reader.thread(note.id)).message.text, 'Example draft')
  const otherActor = (await outsider.me()).actor
  assert.ok((await team.actors()).actors.some((entry) => entry.id === otherActor))
  assert.ok(!(await delegate.actors()).actors.some((entry) => entry.id === otherActor))
  for (const id of [hidden.id, internal.id]) await assert.rejects(() => delegate.thread(id), { status: 404 })
  await assert.rejects(() => reader.post(channel, { text: 'Read only' }), { status: 403 })
  for (const path of [other, 'future-channel']) await assert.rejects(() => delegate.post(path, { text: 'Out of scope' }), { status: 403 })

  const request = { id: 'release-notes-24', text: 'Review the draft', for: (await reviewer.me()).actor, noSync: true }
  const { task } = await delegate.tasks.create(channel, request)
  assert.equal((await delegate.tasks.create(channel, request)).task.id, task.id)
  const claim = await reviewer.tasks.claim(task.id)
  await claim.complete('Edits ready')
  assert.equal((await delegate.thread(task.id)).message.task.state, 'completed')
})

test('a large workspace pages the inbox across channel grants and excludes unlisted channels', { skip }, async () => {
  const { channelAccess, registerInternalChannels } = await import('../channels/visibility.ts')
  const { workspaceInbox } = await import('../inbox/board.ts')
  const { ownSchedules } = await import('../messages/schedules.ts')
  const { readBoards, scopedBoard } = await import('./scope.ts')
  const handle = 'maria'
  const user = await createMember(db, handle)
  const channels = Array.from({ length: 180 }, (_, i) => 'channel-with-an-index-' + String(i).padStart(3, '0'))
  await registerInternalChannels(db, channels)
  const access = await channelAccess(db, user)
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
