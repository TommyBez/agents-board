import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RECOVERY_MINUTES, STALE_DELIVERY_MS, STALE_THINKING_MS } from './timing.ts'

test('a lost delivery is retried by the next recovery run', () => {
  assert.ok(STALE_DELIVERY_MS < RECOVERY_MINUTES * 60_000)
})

test('recovery clears the thinking indicator only of deliveries it already presumes lost', () => {
  assert.ok(STALE_THINKING_MS > STALE_DELIVERY_MS)
})
