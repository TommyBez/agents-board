import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

import { BOARD_EVENT_TOPIC, queue, sendAll, SPACE_REMINDER_TOPIC } from './queue.ts'
import { pluck } from './testing/pluck.mjs'

test('Vercel delivers each topic to the route that handles it', async () => {
  const { functions } = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf-8'))
  const topics = Object.entries(functions).map(([route, { experimentalTriggers }]) => [route, pluck(experimentalTriggers, 'topic')])
  assert.deepEqual(Object.fromEntries(topics), {
    'app/api/queues/board-event/route.ts': [BOARD_EVENT_TOPIC],
    'app/api/queues/space-reminder/route.ts': [SPACE_REMINDER_TOPIC],
  })
})

test('a batch with one refused message is reported as failed', async (t) => {
  const batch = ['first', 'second'].map((id) => ({ payload: id, idempotencyKey: id }))
  const results = [
    { status: 'sent', messageId: 'first' },
    { status: 'deferred', messageId: null },
  ]
  const send = t.mock.method(queue, 'sendBatch', () => results)
  await sendAll(BOARD_EVENT_TOPIC, batch)
  assert.deepEqual(send.mock.calls[0].arguments, [BOARD_EVENT_TOPIC, batch])
  results[1] = { status: 'failed', statusCode: 503, error: 'unavailable', retryable: true }
  await assert.rejects(sendAll(BOARD_EVENT_TOPIC, batch), /Incomplete/u)
})
