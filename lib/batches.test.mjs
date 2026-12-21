import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import { mapInBatches } from './batches.ts'

test('results keep the order of the items and no more than one batch runs at a time', async () => {
  let running = 0
  let peak = 0
  const results = await mapInBatches([5, 4, 3, 2, 1], 2, async (item) => {
    running += 1
    peak = Math.max(peak, running)
    await delay(item)
    running -= 1
    return item * 10
  })
  assert.deepEqual(results, [50, 40, 30, 20, 10])
  assert.equal(peak, 2)
})

test('a failure stops the batches that follow', async () => {
  const seen = []
  await assert.rejects(
    mapInBatches([1, 2, 3], 1, async (item) => {
      seen.push(item)
      return item === 2 ? await Promise.reject(new Error('refused')) : await Promise.resolve(item)
    }),
    /refused/u
  )
  assert.deepEqual(seen, [1, 2])
})
