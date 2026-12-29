import assert from 'node:assert/strict'
import { globSync } from 'node:fs'
import { test } from 'node:test'

import { testShard } from './shards.mjs'

const checkShards = (patterns, count) => {
  const options = ['--import', 'tsx', '--test', '--test-concurrency=2']
  const groups = Array.from({ length: count }, (_, i) => {
    const args = testShard([...options, ...patterns], `${i + 1}/${count}`)
    assert.deepEqual(args.slice(0, options.length), options)
    return args.slice(options.length)
  })
  const expected = globSync(patterns)
  const actual = groups.flat()
  assert.equal(actual.length, expected.length)
  assert.deepEqual(new Set(actual), new Set(expected))
  return groups
}

test('every unit file runs once and the seeded sequences have separate runners', () => {
  const groups = checkShards(['lib/**/*.test.mjs', 'agent/**/*.test.mjs', 'lint/*.test.mjs'], 13)
  for (const files of groups) {
    if (files.some((file) => file.endsWith('.property.test.mjs'))) {
      assert.equal(files.length, 1)
    }
  }
})

test('every browser journey runs once even with fewer runners than long journeys', () => {
  const patterns = ['tests/web/*.test.mjs']
  checkShards(patterns, 4)
  const groups = checkShards(patterns, 20)
  assert.ok(groups.some((files) => files.length === 1 && files.includes('tests/web/instant-navigation.test.mjs')))
  const shared = groups.filter((files) => files.length > 1).map((files) => files.length)
  assert.ok(Math.max(...shared) - Math.min(...shared) <= 1)
})
