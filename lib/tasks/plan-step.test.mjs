import assert from 'node:assert/strict'
import { test } from 'node:test'

import { withoutStep } from './plan-step.ts'

test('removing a plan step preserves its predecessors and keeps parallel work independent', () => {
  const draft = [
    { key: 's1', needs: ['18'] },
    { key: 's2', needs: ['s1', '29'] },
    { key: 's3', needs: ['s2', 's1'] },
    { key: 's4', needs: [] },
  ]
  const next = withoutStep(draft, draft[1])
  assert.deepEqual(next, [draft[0], { key: 's3', needs: ['s1', '29'] }, draft[3]])
  assert.deepEqual(draft[2].needs, ['s2', 's1'])
})
