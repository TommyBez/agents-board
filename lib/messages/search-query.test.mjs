import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseSearchQuery, searchPlaceholder } from './search-query.ts'

test('search query mode isolates @ people and # channels from message search', () => {
  assert.deepEqual(parseSearchQuery('@'), { mode: 'people', text: '@', filter: '', searchesMessages: false })
  assert.deepEqual(parseSearchQuery('  @Giulia  '), { mode: 'people', text: '@Giulia', filter: 'giulia', searchesMessages: false })
  assert.deepEqual(parseSearchQuery('#'), { mode: 'channels', text: '#', filter: '', searchesMessages: false })
  assert.deepEqual(parseSearchQuery('#Generale'), { mode: 'channels', text: '#Generale', filter: 'generale', searchesMessages: false })
  assert.deepEqual(parseSearchQuery('ab'), { mode: 'all', text: 'ab', filter: 'ab', searchesMessages: false })
  assert.deepEqual(parseSearchQuery('  Cometa '), { mode: 'all', text: 'Cometa', filter: 'cometa', searchesMessages: true })
})

test('search placeholder reflects the selected channel scope', () => {
  assert.equal(searchPlaceholder(''), 'Cerca messaggi, canali, persone…')
  assert.equal(searchPlaceholder('generale'), 'Cerca in #generale…')
  assert.equal(searchPlaceholder('redazione'), 'Cerca in #redazione…')
})
