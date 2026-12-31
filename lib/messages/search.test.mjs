import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BoardError } from '@vercel/board'

import { channelAccess } from '../channels/visibility.ts'
import { INTERNAL } from '../spaces/identity.ts'
import { createMember, joinChannel, leaveChannel, registerChannel, testWorkspace, INTERNAL_SPACE } from '../testing/workspace.mjs'

const { team, db } = await testWorkspace({ channels: ['alpha', 'zeta'] })
const center = 'general/0a1b2c3d'
await registerChannel(db, { path: center, name: 'center' })

test('channel-only Board search pages through readable channels without treating scans as complete', async () => {
  const { searchThreads } = await import('./search.ts')
  const { openChannel } = await import('../channels/manage.ts')
  const viewer = await createMember(db, 'luce')
  const owner = await createMember(db, 'pina')
  await openChannel(INTERNAL_SPACE, 'budget', { userId: owner, isPrivate: true })
  await Array.fromAsync(['alpha', 'budget', center, 'zeta'], async (channel) => {
    await team.post(channel, { text: `albatross ${channel}` })
  })
  const searched = new Set()
  const board = {
    async threads(query) {
      if (!query.channel) {
        throw new BoardError('not_supported', 'Channel required', 501)
      }
      searched.add(query.channel)
      if (query.channel === 'general') {
        throw new BoardError('unavailable', 'Server offline', 503)
      }
      return { ...(await team.threads(query)), scanned: 1 }
    },
  }
  const query = { text: 'albatross', limit: 10 }
  const access = await channelAccess(db, viewer, { organizationId: INTERNAL })
  const first = await searchThreads(board, access, query, 2)
  assert.equal(first.nextChannelsFrom, 'general')
  assert.equal(first.complete, false)
  assert.deepEqual(
    first.searched.map(({ channel, matches, scanned }) => ({ channel, matches, scanned })),
    ['alpha', 'center'].map((channel) => ({ channel, matches: 1, scanned: 1 }))
  )
  assert.deepEqual(first.threads.map((r) => r.message.channel).toSorted(), ['alpha', center])
  const second = await searchThreads(board, access, { ...query, channelsFrom: first.nextChannelsFrom }, 2)
  assert.equal(second.nextChannelsFrom, null)
  assert.equal(second.complete, false)
  assert.equal(second.threads[0].message.channel, 'zeta')
  assert.deepEqual(
    second.failed.map(({ channel }) => channel),
    ['general']
  )
  assert.deepEqual(searched, new Set(['alpha', center, 'general', 'zeta']))
  const { searched: scope } = await searchThreads(board, access, { ...query, channel: center })
  assert.deepEqual(
    scope.map(({ channel }) => channel),
    ['center']
  )
  await assert.rejects(searchThreads(board, access, { ...query, before: 'opaque' }), { code: 'not_supported' })
})

test('channel scans recheck access after the Board call and hide even the name of a revoked channel', async () => {
  const { searchThreads } = await import('./search.ts')
  const { openChannel } = await import('../channels/manage.ts')
  const viewer = await createMember(db, 'isla')
  const owner = await createMember(db, 'pietro')
  const {
    channel: { path },
  } = await openChannel(INTERNAL_SPACE, 'vault', { userId: owner, isPrivate: true })
  await joinChannel(db, path, viewer)
  await team.post(path, { text: 'albatross budget' })
  const board = {
    async threads(query) {
      if (!query.channel) {
        throw new BoardError('not_supported', 'Channel required', 501)
      }
      const page = await team.threads(query)
      if (query.channel === path) {
        assert.equal(page.threads.length, 1)
        await leaveChannel(db, path, viewer)
      }
      return page
    },
  }
  const access = await channelAccess(db, viewer, { organizationId: INTERNAL })
  const result = await searchThreads(board, access, { text: 'albatross', limit: 10 })
  const currentAccess = await access.recheck()
  assert.equal(currentAccess.canRead(path), false)
  assert.doesNotMatch(JSON.stringify(result), new RegExp(`vault|${path}`, 'u'))
})

test('a native search across channels drops the matches of a channel left while Board was answering', async () => {
  const { searchThreads } = await import('./search.ts')
  const { openChannel } = await import('../channels/manage.ts')
  const viewer = await createMember(db, 'vera')
  const owner = await createMember(db, 'nico')
  const {
    channel: { path },
  } = await openChannel(INTERNAL_SPACE, 'safe', { userId: owner, isPrivate: true })
  await joinChannel(db, path, viewer)
  await team.post(path, { text: 'cormorant hidden' })
  const open = await team.post('alpha', { text: 'cormorant free' })
  const board = {
    async threads(query) {
      const page = await team.threads(query)
      assert.equal(page.threads.length, 2)
      await leaveChannel(db, path, viewer)
      return page
    },
  }
  const access = await channelAccess(db, viewer, { organizationId: INTERNAL })
  const { threads, searched } = await searchThreads(board, access, { text: 'cormorant', limit: 10 })
  assert.deepEqual(
    threads.map(({ message }) => message.id),
    [open.id]
  )
  assert.deepEqual(
    searched.map(({ channel, matches }) => ({ channel, matches })),
    [{ channel: '*', matches: 1 }]
  )
})
