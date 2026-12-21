import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BoardError } from '@vercel/board'

import { channelAccess, INTERNAL_SCOPE } from '../channels/visibility.ts'
import { createMember, joinChannel, leaveChannel, testWorkspace } from '../testing/workspace.mjs'

const { team, db } = await testWorkspace({ channels: ['alpha', 'centro', 'zeta'], sharedBoard: true })

test('channel-only Board search pages through readable channels without treating scans as complete', async () => {
  const { searchThreads } = await import('./search.ts')
  const { openChannel } = await import('../channels/directory.ts')
  const viewer = await createMember(db, 'luce')
  const owner = await createMember(db, 'pina')
  await openChannel(team, 'budget', owner, true)
  await Array.fromAsync(['alpha', 'budget', 'centro', 'zeta'], async (channel) => {
    await team.post(channel, { text: `albatros ${channel}` })
  })
  const searched = new Set()
  const board = {
    async threads(query) {
      if (!query.channel) {
        throw new BoardError('not_supported', 'Channel required', 501)
      }
      searched.add(query.channel)
      if (query.channel === 'generale') {
        throw new BoardError('unavailable', 'Server offline', 503)
      }
      return { ...(await team.threads(query)), scanned: 1 }
    },
  }
  const query = { text: 'albatros', limit: 10 }
  const access = await channelAccess(db, viewer, INTERNAL_SCOPE)
  const first = await searchThreads(board, access, query, 2)
  assert.equal(first.nextChannelsFrom, 'generale')
  assert.equal(first.complete, false)
  assert.equal(first.searched[0].scanned, 1)
  assert.deepEqual(first.threads.map((r) => r.message.channel).toSorted(), ['alpha', 'centro'])
  const second = await searchThreads(board, access, { ...query, channelsFrom: first.nextChannelsFrom }, 2)
  assert.equal(second.nextChannelsFrom, null)
  assert.equal(second.complete, false)
  assert.equal(second.threads[0].message.channel, 'zeta')
  assert.deepEqual(
    second.failed.map(({ channel }) => channel),
    ['generale']
  )
  assert.deepEqual(searched, new Set(['alpha', 'centro', 'generale', 'zeta']))
  await assert.rejects(searchThreads(board, access, { ...query, before: 'opaque' }), { code: 'not_supported' })
})

test('channel scans recheck access after the Board call and hide even the name of a revoked channel', async () => {
  const { searchThreads } = await import('./search.ts')
  const { openChannel } = await import('../channels/directory.ts')
  const viewer = await createMember(db, 'isla')
  const owner = await createMember(db, 'pietro')
  await openChannel(team, 'vault', owner, true)
  await joinChannel(db, 'vault', viewer)
  await team.post('vault', { text: 'albatros budget' })
  const board = {
    async threads(query) {
      if (!query.channel) {
        throw new BoardError('not_supported', 'Channel required', 501)
      }
      const page = await team.threads(query)
      if (query.channel === 'vault') {
        assert.equal(page.threads.length, 1)
        await leaveChannel(db, 'vault', viewer)
      }
      return page
    },
  }
  const access = await channelAccess(db, viewer, INTERNAL_SCOPE)
  const result = await searchThreads(board, access, { text: 'albatros', limit: 10 })
  const currentAccess = await access.recheck()
  assert.equal(currentAccess.canRead('vault'), false)
  assert.doesNotMatch(JSON.stringify(result), /vault/u)
})
