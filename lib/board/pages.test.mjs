import assert from 'node:assert/strict'
import { test } from 'node:test'

import { collectPages } from './pages.ts'

const source = (calls) => (cursor, collected) => {
  calls.push([cursor, collected])
  const start = Number(cursor ?? 0)
  return Promise.resolve({ items: [start, start + 1], cursor: start < 4 ? String(start + 2) : null })
}

test('every page is read until the cursor ends', async () => {
  const calls = []
  assert.deepEqual(await collectPages(source(calls)), { items: [0, 1, 2, 3, 4, 5], next: null })
  assert.deepEqual(calls, [
    [undefined, 0],
    ['2', 2],
    ['4', 4],
  ])
})

test('a limit on items or pages stops the reading and keeps the cursor of what is left', async () => {
  const limited = []
  assert.deepEqual(await collectPages(source(limited), { maxItems: 3 }), { items: [0, 1, 2, 3], next: '4' })
  assert.equal(limited.length, 2)
  assert.deepEqual(await collectPages(source([]), { maxPages: 1 }), { items: [0, 1], next: '2' })
})
