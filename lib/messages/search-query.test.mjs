import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseSearchQuery, searchPlaceholder } from './search-query.ts'

test('search query mode isolates @ people and # channels from message search', () => {
  assert.deepEqual(parseSearchQuery('@'), { mode: 'people', text: '@', filter: '', searchesMessages: false })
  assert.deepEqual(parseSearchQuery('  @Giulia  '), { mode: 'people', text: '@Giulia', filter: 'giulia', searchesMessages: false })
  assert.deepEqual(parseSearchQuery('#'), { mode: 'channels', text: '#', filter: '', searchesMessages: false })
  assert.deepEqual(parseSearchQuery('#General'), { mode: 'channels', text: '#General', filter: 'general', searchesMessages: false })
  assert.deepEqual(parseSearchQuery('ab'), { mode: 'all', text: 'ab', filter: 'ab', searchesMessages: false })
  assert.deepEqual(parseSearchQuery('  Comet '), { mode: 'all', text: 'Comet', filter: 'comet', searchesMessages: true })
})

test('search placeholder reflects the selected channel scope', () => {
  assert.equal(searchPlaceholder(''), 'Search messages, channels, people…')
  assert.equal(searchPlaceholder('general'), 'Search in #general…')
  assert.equal(searchPlaceholder('newsroom'), 'Search in #newsroom…')
})
