import assert from 'node:assert/strict'
import { test } from 'node:test'

import { actingAs } from '../testing/actions.mjs'
import { createPilot } from '../testing/spaces.mjs'
import { createMember, INTERNAL_SPACE, registerChannel, sessionOf, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace()

test('a person follows a channel by its name, and only one they can read', async (t) => {
  const { updateInbox } = await import('./actions.ts')
  const { followedChannels } = await import('./board.ts')
  await registerChannel(db, { path: 'general/0a1b2c3d', name: 'copy' })
  const reader = { userId: await createMember(db, 'lia'), handle: 'lia' }
  const change = async (input) => await actingAs(t, reader.userId, async () => await updateInbox({ space: INTERNAL_SPACE.path, ...input }))
  assert.deepEqual(await change({ action: 'follow', channel: 'copy' }), { ok: true })
  assert.deepEqual(await followedChannels(await sessionOf(reader)), ['copy'])
  assert.deepEqual(await change({ action: 'follow', channel: 'elsewhere' }), { ok: false, error: 'Channel unavailable.' })
  assert.deepEqual(await change({ action: 'unfollow', channel: 'copy' }), { ok: true })
  assert.deepEqual(await followedChannels(await sessionOf(reader)), [])
})

test('markAllInboxRead clears unread items only in the chosen open space', async (t) => {
  const { markAllInboxRead } = await import('./actions.ts')
  const { unreadSummary } = await import('./board.ts')
  const { changeStatus } = await import('../spaces/manage.ts')
  const { studio, customer, path } = await createPilot(db, 'Wave', 'olga', 'omar')
  await team.as(studio.handle).inbox.follow({ channel: 'general' })
  await team.as(studio.handle).inbox.follow({ channel: path })
  await team.as('piero').post('general', { text: 'Internal news', noSync: true })
  await team.as(customer.handle).post(path, { text: 'Client news', noSync: true })

  const internalBefore = await unreadSummary(await sessionOf(studio))
  const clientBefore = await unreadSummary(await sessionOf(studio, path))
  assert.equal(internalBefore.count, 1)
  assert.equal(clientBefore.count, 1)

  const cleared = await actingAs(t, studio.userId, async () => await markAllInboxRead({ space: path }))
  assert.deepEqual(cleared, { ok: true })
  const clientAfter = await unreadSummary(await sessionOf(studio, path))
  const internalAfter = await unreadSummary(await sessionOf(studio))
  assert.equal(clientAfter.count, 0)
  assert.equal(internalAfter.count, 1)

  const outsider = await actingAs(t, customer.userId, async () => await markAllInboxRead({ space: INTERNAL_SPACE.path }))
  assert.deepEqual(outsider, { ok: false, error: 'Space not available.' })

  await changeStatus(studio.userId, path, 'paused')
  const paused = await actingAs(t, studio.userId, async () => await markAllInboxRead({ space: path }))
  assert.deepEqual(paused, { ok: false, error: 'Space not available.' })
})
