import assert from 'node:assert/strict'
import { test } from 'node:test'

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
  for (const root of roots.slice(0, 4)) {
    await board.tasks.cancel(root.id, 'Out of scope')
  }
  for (const root of roots.slice(4, 7)) {
    const claim = await board.tasks.claim(root.id)
    await claim.complete('Done')
  }
  const failing = await board.tasks.claim(roots[7].id)
  await failing.fail('Review')
  const rows = []
  let after
  do {
    const page = await dashboardPage(board, { channel, after, label: ['project=Board'], limit: 3 })
    rows.push(...page.tasks.map((row) => row.message))
    after = page.next
    assert.ok(rows.length <= roots.length)
  } while (after)
  assert.deepEqual(
    rows.slice(0, 3).map((root) => root.task.state),
    ['ready', 'ready', 'failed']
  )
  assert.deepEqual(new Set(rows.map(({ id }) => id)), new Set(roots.map(({ id }) => id)))
  await assert.rejects(dashboardPage(board, { channel, after: 'bad-page', limit: 3 }), { code: 'invalid_cursor' })
})
