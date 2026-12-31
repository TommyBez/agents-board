import assert from 'node:assert/strict'
import { before, test } from 'node:test'

import { isolateProcess } from '../../testing/environment.mjs'

let decodeJob
let openEndpoint
let seal

before(async () => {
  isolateProcess()
  ;({ seal } = await import('../../queue.ts'))
  ;({ decodeJob } = await import('./queue.ts'))
  ;({ openEndpoint } = await import('./store.ts'))
})

const message = {
  change_id: 'evt_1',
  space: 'internal',
  message_id: 'm1',
  thread_id: 'm1',
  channel_name: 'release',
  created_at: 1,
  is_root: true,
}
const job = {
  id: 'job',
  sourceId: 'source',
  subscriptionId: 'subscription',
  generation: 'generation',
  notice: { eventId: 'evt_1', timestamp: '2026-01-01T00:00:00.000Z', cursor: null, name: 'messageboard.message.posted', data: message },
}
const tampered = (sealed) => (sealed.startsWith('0') ? '1' : '0') + sealed.slice(1)

test('a sealed event job is read back whole, and a tampered, foreign or incomplete one is rejected', async () => {
  const sealJob = async (value) => await seal('mcp-event', JSON.stringify(value))
  const sealed = await sealJob(job)
  assert.deepEqual(await decodeJob(sealed), job)
  const { generation: _, ...incomplete } = job
  const corrupted = [
    '',
    'not sealed',
    tampered(sealed),
    await seal('mcp-webhook:subscription', JSON.stringify(job)),
    await seal('mcp-event', '{'),
    await sealJob(null),
    await sealJob(incomplete),
    await sealJob({ ...job, notice: { ...job.notice, name: 'message.deleted' } }),
    await sealJob({ ...job, notice: { ...job.notice, data: { ...message, created_at: 'yesterday' } } }),
  ]
  await Promise.all(
    corrupted.map(async (payload) => {
      await assert.rejects(decodeJob(payload))
    })
  )
})

test('a sealed endpoint opens only for its own subscription and only with an address and a secret', async () => {
  const id = 'subscription'
  const target = { url: 'https://hooks.example.test', secret: 'whsec' }
  const sealFor = async (owner, value) => await seal(`mcp-webhook:${owner}`, JSON.stringify(value))
  const endpoint = await sealFor(id, target)
  assert.deepEqual(await openEndpoint({ id, endpoint }), { id, ...target })
  const corrupted = [
    '',
    tampered(endpoint),
    await sealFor('other', target),
    await seal(`mcp-webhook:${id}`, '{'),
    await sealFor(id, { url: target.url }),
    await sealFor(id, { ...target, secret: 7 }),
  ]
  await Promise.all(
    corrupted.map(async (sealed) => {
      await assert.rejects(openEndpoint({ id, endpoint: sealed }))
    })
  )
})
