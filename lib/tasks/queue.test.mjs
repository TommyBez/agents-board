import assert from 'node:assert/strict'
import { test } from 'node:test'

import { collectPages } from '../board/pages.ts'
import { pluck } from '../testing/pluck.mjs'
import { testWorkspace } from '../testing/workspace.mjs'

const { team } = await testWorkspace({ channels: ['archive'], sharedBoard: true })

test('dashboard paging starts with current work even behind an archive and exhausts each state once', async () => {
  const { dashboardPage } = await import('./queue.ts')
  const board = team.as('manager')
  const channel = 'archive'
  const roots = await board.tasks.createMany(
    channel,
    Array.from({ length: 10 }, (_, n) => ({
      text: `Work ${n}`,
      labels: { project: 'Board' },
    }))
  )
  await Array.fromAsync(roots.slice(0, 4), async (root) => {
    await board.tasks.cancel(root.id, 'Out of scope')
  })
  await Array.fromAsync(roots.slice(4, 7), async (root) => {
    const claim = await board.tasks.claim(root.id)
    await claim.complete('Done')
  })
  const failing = await board.tasks.claim(roots[7].id)
  await failing.fail('Review')
  const { items: rows } = await collectPages(
    async (after) => {
      const { tasks, next } = await dashboardPage(board, { channel, after, label: ['project=Board'], limit: 3 })
      return { items: pluck(tasks, 'message'), cursor: next }
    },
    { maxItems: roots.length + 1 }
  )
  assert.equal(rows.length, roots.length)
  assert.deepEqual(pluck(pluck(rows, 'task'), 'state').slice(0, 3), ['ready', 'ready', 'failed'])
  assert.deepEqual(new Set(pluck(rows, 'id')), new Set(pluck(roots, 'id')))
  await assert.rejects(dashboardPage(board, { channel, after: 'bad-page', limit: 3 }), { code: 'invalid_cursor' })
})
