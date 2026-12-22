import { AsyncLocalStorage } from 'node:async_hooks'
import { after, mock } from 'node:test'

const EVE = 'https://eve.example.test/turns'
const EXCHANGES = [
  /^GET .*\/api\/board\/messages\/\d+$/u,
  /^POST .*\/api\/board\/tasks\/\d+\/(?:block|claim|complete|fail|release|renew)$/u,
  /^POST .*\/turns$/u,
]
const CLAIM_WRITE = /^(?:insert into|update) "dev_agent_claim"/u
const SETTLEMENTS = new Set(['complete', 'block', 'fail'])

const SHORTEST_LEASE_MS = 30_000

const current = new AsyncLocalStorage()

const nameOf = ({ method, url }) => `${method} ${new URL(url).pathname}`
const lastPart = (exchange) => exchange.name.split('/').at(-1)

export const isClaim = (exchange) => lastPart(exchange) === 'claim'
export const isRelease = (exchange) => lastPart(exchange) === 'release'
export const isRenewal = (exchange) => lastPart(exchange) === 'renew'
export const isSettlement = (exchange) => SETTLEMENTS.has(lastPart(exchange))
export const isTurnStart = (exchange) => lastPart(exchange) === 'turns'
export const isTaskRead = (exchange) => /\/messages\/\d+$/u.test(exchange.name)

const inMemoryEve = () => {
  const turns = new Map()
  const answer = async (request) => {
    const { auth, idempotencyKey } = await request.json()
    if (!turns.has(idempotencyKey)) {
      turns.set(idempotencyKey, auth)
    }
    return Response.json({})
  }
  return { answer, turnsOf: (thread) => [...turns.values()].filter(({ attributes }) => attributes.thread === thread) }
}

export const sendToEve = (_channel, { thread }) => ({
  send: async (text, { auth, idempotencyKey }) => {
    await fetch(EVE, { method: 'POST', body: JSON.stringify({ thread, text, auth, idempotencyKey }) })
  },
})

const nextStop = async (worker) => {
  await Promise.race([worker.finished, worker.arrival.promise])
}

export const startProcess = async (details, work) => {
  const worker = { ...details, done: false, exchange: null, arrival: Promise.withResolvers(), failsClaimWrites: false }
  worker.finished = current.run(worker, async () => {
    try {
      worker.result = await work()
    } catch (error) {
      worker.error = error
    } finally {
      worker.done = true
    }
  })
  await nextStop(worker)
  return worker
}

const waitForAnswer = async (worker, request) => {
  const answer = Promise.withResolvers()
  worker.exchange = { name: nameOf(request), request, answer, response: null }
  worker.arrival.resolve()
  return await answer.promise
}

const resume = async (worker, settle) => {
  const { exchange } = worker
  worker.exchange = null
  worker.arrival = Promise.withResolvers()
  settle(exchange)
  await nextStop(worker)
}

export const loseConnection = async (worker) => {
  await resume(worker, ({ answer }) => {
    answer.reject(new TypeError('fetch failed'))
  })
}

export const deliverAnswer = async (worker) => {
  await resume(worker, ({ answer, response }) => {
    answer.resolve(response)
  })
}

const manualClock = () => {
  const clock = { ahead: 0 }
  const timers = new Set()
  const now = Date.now.bind(Date)
  const wait = globalThis.setTimeout
  mock.method(Date, 'now', () => now() + clock.ahead)
  mock.method(globalThis, 'setTimeout', (run, delay, ...values) => {
    if (delay < SHORTEST_LEASE_MS - 1000) {
      return wait(run, delay, ...values)
    }
    timers.add({ run, dueAt: Date.now() + delay })
    return { unref: () => null }
  })
  const ringTimers = () => {
    for (const timer of timers) {
      if (timer.dueAt <= Date.now()) {
        timers.delete(timer)
        timer.run()
      }
    }
  }
  return { clock, ringTimers }
}

export const devLifecycle = (agentDatabase) => {
  const board = globalThis.fetch
  const eve = inMemoryEve()
  const { clock, ringTimers } = manualClock()
  const pool = agentDatabase.$client
  const query = pool.query.bind(pool)

  const service = async (request) => await (request.url === EVE ? eve.answer(request) : board(request))

  mock.method(globalThis, 'fetch', async (input, init) => {
    const request = new Request(input, init)
    const worker = current.getStore()
    const pauses = worker && EXCHANGES.some((pattern) => pattern.test(nameOf(request)))
    return await (pauses ? waitForAnswer(worker, request) : service(request))
  })
  mock.method(pool, 'query', async (statement, values) => {
    if (current.getStore()?.failsClaimWrites && CLAIM_WRITE.test(statement.text)) {
      throw new Error('connection terminated')
    }
    return await query(statement, values)
  })
  after(async () => {
    mock.restoreAll()
    await pool.end()
  })

  const reachService = async (exchange) => {
    exchange.response = await service(exchange.request)
    return exchange.response
  }
  return { clock, ringTimers, eve, reachService }
}
