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

export const testSequences = (url, name, { seed, numRuns }, prepare) => {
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
    const { property, required } = await prepare(record)
    await check(property, { seed, ...batch })
    return { counts, required }
  }
  test(name, async (t) => {
    if (!isMainThread) {
      const { counts } = await run(workerData.batch)
      parentPort.postMessage(counts, [])
      return
    }
    const workers = Math.min(availableParallelism(), 4, numRuns)
    const start = (i) => Math.floor((i * numRuns) / workers)
    const batch = (i) => ({ path: String(start(i)), numRuns: start(i + 1) - start(i) })
    const [main, ...others] = await Promise.all([
      run(batch(0)),
      ...Array.from({ length: workers - 1 }, async (_, i) => await inWorker(url, name, batch(i + 1))),
    ])
    const reached = main.counts
    for (const counts of others) {
      for (const [state, count] of counts) {
        reached.set(state, (reached.get(state) ?? 0) + count)
      }
    }
    t.diagnostic(JSON.stringify(Object.fromEntries(reached)))
    assert.deepEqual(
      main.required.filter((state) => !reached.has(state)),
      [],
      'states no sequence reached'
    )
  })
}
