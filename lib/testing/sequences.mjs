import assert from 'node:assert/strict'
import { once } from 'node:events'
import { availableParallelism } from 'node:os'
import { text } from 'node:stream/consumers'
import { test } from 'node:test'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'

import { assert as check } from 'fast-check'

const inWorker = async (url, name, batch) => {
  const worker = new Worker(new URL(url), {
    workerData: { name, batch },
    env: { ...process.env, NODE_TEST_CONTEXT: '' },
    stdout: true,
  })
  const log = text(worker.stdout)
  let result
  worker.on('message', (counts) => {
    result = counts
  })
  const [code] = await once(worker, 'exit')
  assert.equal(code, 0, await log)
  assert.ok(result)
  return result
}

export const testSequences = (url, name, { seed, numRuns, required }, property) => {
  if (!isMainThread && workerData.name !== name) {
    return
  }
  const run = async (batch) => {
    const counts = new Map()
    const record = (states) => {
      for (const state of states) {
        counts.set(state, (counts.get(state) ?? 0) + 1)
      }
    }
    await check(property(record), { seed, ...batch })
    return counts
  }
  test(name, async (t) => {
    if (!isMainThread) {
      parentPort.postMessage(await run(workerData.batch), [])
      return
    }
    const workers = Math.min(availableParallelism(), 4, numRuns)
    const start = (i) => Math.floor((i * numRuns) / workers)
    const batches = await Promise.all(
      Array.from({ length: workers }, async (_, i) => {
        const batch = { path: String(start(i)), numRuns: start(i + 1) - start(i) }
        return i === 0 ? await run(batch) : await inWorker(url, name, batch)
      })
    )
    const reached = new Map()
    for (const counts of batches) {
      for (const [state, count] of counts) {
        reached.set(state, (reached.get(state) ?? 0) + count)
      }
    }
    t.diagnostic(JSON.stringify(Object.fromEntries(reached)))
    assert.deepEqual(
      required.filter((state) => !reached.has(state)),
      [],
      'states no sequence reached'
    )
  })
}
