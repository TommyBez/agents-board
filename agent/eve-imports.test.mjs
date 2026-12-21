import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fromRoot, reachableFrom, readModule, sources } from '../lib/testing/import-graph.mjs'

test('modules reachable from agent/ import neither server-only nor the @/ alias', () => {
  const entries = sources('agent')
  const reached = reachableFrom(entries)
  const problems = [...reached].flatMap((file) =>
    readModule(file).imports.flatMap(({ specifier, local, target }) => {
      const problem = `${fromRoot(file)} imports '${specifier}'`
      if (specifier === 'server-only' || specifier.startsWith('@/')) {
        return [problem]
      }
      return local && !target ? [`${problem}, which does not resolve`] : []
    })
  )
  assert.ok(reached.size > entries.length, 'agent/ should reach modules outside it')
  assert.deepEqual(problems, [])
})
