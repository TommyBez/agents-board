import assert from 'node:assert/strict'
import { test } from 'node:test'

import { LEASE_CHECK_MS } from '../../lib/dev-agent/timing.ts'

test('the Eve sleep tool cannot wait past the next lease check', async () => {
  const { default: sleep } = await import('./sleep.ts')
  const seconds = LEASE_CHECK_MS / 1000
  const schema = sleep.inputSchema['~standard']
  const allowed = await schema.validate({ seconds })
  const tooLong = await schema.validate({ seconds: seconds + 1 })
  assert.deepEqual(allowed.value, { seconds })
  assert.ok(tooLong.issues.length)
})
