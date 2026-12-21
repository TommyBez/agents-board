import { AsyncLocalStorage } from 'node:async_hooks'
import { after, mock } from 'node:test'

import { publicationBranch, REPOSITORY_SLUG } from '../dev-agent/repository.ts'

const EVE = 'https://eve.example.test/turns'
const TOKENS = 'https://api.vercel.com/v1/connect/token/'
const GITHUB = `https://api.github.com/repos/${REPOSITORY_SLUG}`
const EXCHANGES = [
  /^GET .*\/api\/board\/messages\/\d+$/u,
  /^POST .*\/api\/board\/tasks\/\d+\/(?:block|claim|complete|fail|release|renew)$/u,
  /^POST .*\/git\/(?:commits|refs)$/u,
  /^(?:GET|POST) .*\/pulls$/u,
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
export const isBranch = (exchange) => lastPart(exchange) === 'refs'
export const isPullRequest = (exchange) => exchange.name.startsWith('POST') && lastPart(exchange) === 'pulls'
export const isPullRequestSearch = (exchange) => exchange.name.startsWith('GET') && lastPart(exchange) === 'pulls'
export const isSettlement = (exchange) => SETTLEMENTS.has(lastPart(exchange))
export const isTurnStart = (exchange) => lastPart(exchange) === 'turns'
export const isTaskRead = (exchange) => /\/messages\/\d+$/u.test(exchange.name)

const refused = (message) => Response.json({ message }, { status: 422 })

const inMemoryGitHub = () => {
  const branches = new Set()
  const pulls = []
  const openPull = ({ head }) => {
    if (!branches.has(head) || pulls.some((pull) => pull.head === head)) {
      return refused('Validation Failed')
    }
    const number = pulls.length + 1
    const pull = { head, number, html_url: `https://github.com/${REPOSITORY_SLUG}/pull/${number}` }
    pulls.push(pull)
    return Response.json(pull, { status: 201 })
  }
  const createBranch = ({ ref }) => {
    const branch = ref.replace('refs/heads/', '')
    if (branches.has(branch)) {
      return refused('Reference already exists')
    }
    branches.add(branch)
    return Response.json({ ref }, { status: 201 })
  }
  const answer = async (request) => {
    const url = new URL(request.url)
    const path = url.pathname.replace(`/repos/${REPOSITORY_SLUG}`, '')
    if (request.method === 'GET' && path === '/pulls') {
      const [, head] = url.searchParams.get('head').split(':')
      return Response.json(pulls.filter((pull) => pull.head === head))
    }
    if (path === '/pulls') {
      return openPull(await request.json())
    }
    if (path === '/git/refs') {
      return createBranch(await request.json())
    }
    return Response.json({ status: 'identical', sha: 'commit', tree: { sha: 'tree' } })
  }
  return { answer, pullsOf: (id) => pulls.filter(({ head }) => head === publicationBranch(id)) }
}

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
    return { result: () => Promise.withResolvers().promise }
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
  const github = inMemoryGitHub()
  const eve = inMemoryEve()
  const { clock, ringTimers } = manualClock()
  const pool = agentDatabase.$client
  const query = pool.query.bind(pool)

  const service = async (request) => {
    if (request.url.startsWith(TOKENS)) {
      return Response.json({ token: 'github', expiresAt: Number.MAX_SAFE_INTEGER })
    }
    if (request.url === EVE) {
      return await eve.answer(request)
    }
    return await (request.url.startsWith(GITHUB) ? github.answer(request) : board(request))
  }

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
  process.env.VERCEL_OIDC_TOKEN = `local.${Buffer.from(JSON.stringify({ exp: 4_102_444_800 })).toString('base64url')}.test`
  after(async () => {
    mock.restoreAll()
    await pool.end()
  })

  const reachService = async (exchange) => {
    exchange.response = await service(exchange.request)
    return exchange.response
  }
  return { clock, ringTimers, github, eve, reachService }
}
