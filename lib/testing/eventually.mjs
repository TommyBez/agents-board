import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export const eventually = async (find, failure, end = Date.now() + 20_000) => {
  const found = await find()
  if (found) {
    return found
  }
  assert.ok(Date.now() < end, failure)
  await delay(10)
  return await eventually(find, failure, end)
}
