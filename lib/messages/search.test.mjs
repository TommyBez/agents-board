import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BoardError } from '@vercel/board'

import { pluck } from '../testing/pluck.mjs'
import { joinChannel, leaveChannel, testWorkspace } from '../testing/workspace.mjs'

const { team, db, person, accessOf } = await testWorkspace({ channels: ['alpha', 'centro', 'zeta'], sharedBoard: true })
const { openChannel } = await import('../channels/directory.ts')
const { searchThreads } = await import('./search.ts')

const channelOnlyBoard = (read) => ({
  threads: async (query) => {
    if (!query.channel) {
      throw new BoardError('not_supported', 'Channel required', 501)
    }
    return await read(query)
  },
})

test('channel-only Board search pages through readable channels without treating scans as complete', async () => {
  const owner = await person('pina')
  await openChannel(team, 'budget', owner.userId, true)
  await Array.fromAsync(['alpha', 'budget', 'centro', 'zeta'], async (channel) => {
    await team.post(channel, { text: `albatros ${channel}` })
  })
  const searched = new Set()
  const board = channelOnlyBoard(async (query) => {
    searched.add(query.channel)
    if (query.channel === 'generale') {
      throw new BoardError('unavailable', 'Server offline', 503)
    }
    return { ...(await team.threads(query)), scanned: 1 }
  })
  const query = { text: 'albatros', limit: 10 }
  const access = await accessOf(await person('luce'))
  const first = await searchThreads(board, access, query, 2)
  assert.partialDeepStrictEqual(first, { nextChannelsFrom: 'generale', complete: false })
  assert.equal(first.searched[0].scanned, 1)
  assert.deepEqual(first.threads.map((row) => row.message.channel).toSorted(), ['alpha', 'centro'])
  const second = await searchThreads(board, access, { ...query, channelsFrom: first.nextChannelsFrom }, 2)
  assert.partialDeepStrictEqual(second, { nextChannelsFrom: null, complete: false })
  assert.equal(second.threads[0].message.channel, 'zeta')
  assert.deepEqual(pluck(second.failed, 'channel'), ['generale'])
  assert.deepEqual(searched, new Set(['alpha', 'centro', 'generale', 'zeta']))
  await assert.rejects(searchThreads(board, access, { ...query, before: 'opaque' }), { code: 'not_supported' })
})

test('channel scans recheck access after the Board call and hide even the name of a revoked channel', async () => {
  const viewer = await person('isla')
  const owner = await person('pietro')
  await openChannel(team, 'vault', owner.userId, true)
  await joinChannel(db, 'vault', viewer.userId)
  await team.post('vault', { text: 'albatros budget' })
  const board = channelOnlyBoard(async (query) => {
    const page = await team.threads(query)
    if (query.channel === 'vault') {
      assert.equal(page.threads.length, 1)
      await leaveChannel(db, 'vault', viewer.userId)
    }
    return page
  })
  const access = await accessOf(viewer)
  const result = await searchThreads(board, access, { text: 'albatros', limit: 10 })
  const currentAccess = await access.recheck()
  assert.equal(currentAccess.canRead('vault'), false)
  assert.doesNotMatch(JSON.stringify(result), /vault/u)
})
