import assert from 'node:assert/strict'
import { test } from 'node:test'

import { actingAs } from '../testing/actions.mjs'
import { createPilot } from '../testing/spaces.mjs'
import { createMember, INTERNO, registerChannel, sessionOf, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true })

test('a person follows a channel by its name, and only one they can read', async (t) => {
  const { updateInbox } = await import('./actions.ts')
  const { followedChannels } = await import('./board.ts')
  await registerChannel(db, { path: 'generale/0a1b2c3d', name: 'testi' })
  const reader = { userId: await createMember(db, 'lia'), handle: 'lia' }
  const change = async (input) => await actingAs(t, reader.userId, async () => await updateInbox({ space: INTERNO.path, ...input }))
  assert.deepEqual(await change({ action: 'follow', channel: 'testi' }), { ok: true })
  assert.deepEqual(await followedChannels(await sessionOf(reader)), ['testi'])
  assert.deepEqual(await change({ action: 'follow', channel: 'altrove' }), { ok: false, error: 'Canale non disponibile.' })
  assert.deepEqual(await change({ action: 'unfollow', channel: 'testi' }), { ok: true })
  assert.deepEqual(await followedChannels(await sessionOf(reader)), [])
})

test('markAllInboxRead clears unread items only in the chosen open space', async (t) => {
  const { markAllInboxRead } = await import('./actions.ts')
  const { unreadSummary } = await import('./board.ts')
  const { changeStatus } = await import('../spaces/manage.ts')
  const { studio, customer, path } = await createPilot(db, 'Onda', 'olga', 'omar')
  await team.as(studio.handle).inbox.follow({ channel: 'generale' })
  await team.as(studio.handle).inbox.follow({ channel: path })
  await team.as('piero').post('generale', { text: 'Notizia interna', noSync: true })
  await team.as(customer.handle).post(path, { text: 'Notizia cliente', noSync: true })

  const internoBefore = await unreadSummary(await sessionOf(studio))
  const clientBefore = await unreadSummary(await sessionOf(studio, path))
  assert.equal(internoBefore.count, 1)
  assert.equal(clientBefore.count, 1)

  const cleared = await actingAs(t, studio.userId, async () => await markAllInboxRead({ space: path }))
  assert.deepEqual(cleared, { ok: true })
  const clientAfter = await unreadSummary(await sessionOf(studio, path))
  const internoAfter = await unreadSummary(await sessionOf(studio))
  assert.equal(clientAfter.count, 0)
  assert.equal(internoAfter.count, 1)

  const outsider = await actingAs(t, customer.userId, async () => await markAllInboxRead({ space: INTERNO.path }))
  assert.deepEqual(outsider, { ok: false, error: 'Spazio non disponibile.' })

  await changeStatus(studio.userId, path, 'paused')
  const paused = await actingAs(t, studio.userId, async () => await markAllInboxRead({ space: path }))
  assert.deepEqual(paused, { ok: false, error: 'Spazio non disponibile.' })
})
