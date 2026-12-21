import assert from 'node:assert/strict'
import { test } from 'node:test'

import { toggledReaction } from './reactions.ts'

test('toggling a reaction adds the viewer, removes it and drops a reaction nobody keeps', () => {
  const eyes = { emoji: 'eyes', count: 1, mine: false }
  const added = toggledReaction([eyes], 'rocket')
  assert.deepEqual(added, [eyes, { emoji: 'rocket', count: 1, mine: true }])
  assert.deepEqual(toggledReaction(added, 'eyes'), [{ emoji: 'eyes', count: 2, mine: true }, added[1]])
  assert.deepEqual(toggledReaction(added, 'rocket'), [eyes])
  assert.deepEqual(toggledReaction(toggledReaction([eyes], 'eyes'), 'eyes'), [eyes])
})
