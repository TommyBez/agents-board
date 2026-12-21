import assert from 'node:assert/strict'
import { test } from 'node:test'

import { closeAll } from './cleanup.mjs'

test('closers run last to first, include those added while closing and go on after a failure', async () => {
  const closed = []
  const failure = new Error('stuck')
  const closers = [
    () => closed.push('first'),
    () => {
      closed.push('second')
      closers.push(() => closed.push('late'))
      throw failure
    },
    () => closed.push('third'),
  ]
  assert.deepEqual(await closeAll(closers), [failure])
  assert.deepEqual(closed, ['third', 'second', 'late', 'first'])
})
