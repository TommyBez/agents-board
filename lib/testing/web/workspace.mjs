import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import { chromium } from 'playwright-core'

import { closeAll } from '../cleanup.mjs'
import { localEnvironment } from '../environment.mjs'
import { openPort } from '../local-port.mjs'
import { mailbox as openMailbox } from '../resend.mjs'
import { createMember } from '../workspace.mjs'

const require = createRequire(import.meta.url)
const host = '127.0.0.1'
const ADMINISTRATOR = 'giulia'

const running = (server) => server.exitCode === null && server.signalCode === null

const accepts = async (port) => {
  const socket = createConnection({ port, host })
  try {
    await once(socket, 'connect')
    return true
  } catch {
    return false
  } finally {
    socket.destroy()
  }
}

const listens = async (server, port, deadline) => {
  if (Date.now() >= deadline || !running(server)) {
    return false
  }
  if (await accepts(port)) {
    return true
  }
  await delay(100)
  return await listens(server, port, deadline)
}

const openPortExcept = async (taken) => {
  const port = await openPort()
  return port === taken ? openPortExcept(taken) : port
}

const serve = async (pkg, name, args, port, { env, debug, cleanup, output }) => {
  const manifest = require.resolve(`${pkg}/package.json`)
  const bin = path.join(path.dirname(manifest), require(manifest).bin[name])
  const inherited = debug ? 'inherit' : 'ignore'
  const server = spawn(process.execPath, [bin, ...args, '--port', String(port)], {
    env,
    stdio: output ? ['ignore', 'pipe', 'pipe'] : inherited,
  })
  for (const stream of output ? [server.stdout, server.stderr] : []) {
    stream.setEncoding('utf-8')
    stream.on('data', (chunk) => {
      output.push(chunk)
      if (debug) {
        process.stderr.write(chunk)
      }
    })
  }
  cleanup.push(async () => {
    if (!running(server)) {
      return
    }
    const exited = once(server, 'exit', { signal: AbortSignal.timeout(8000) })
    server.kill('SIGTERM')
    try {
      await exited
    } catch {
      if (running(server)) {
        server.kill('SIGKILL')
      }
    }
  })
  if (!(await listens(server, port, Date.now() + 30_000))) {
    throw new Error(`${name} failed to start. Check for an existing dev server and the local build.`)
  }
}

const saveTraces = async (contexts, { dir, name }) => {
  const latest = contexts.length - 1
  await Promise.all(
    contexts.map(async (context, index) => {
      const file = index === latest ? `${name}.zip` : `${name}-${index + 1}.zip`
      await context.tracing.stop({ path: path.join(dir, file) })
    })
  )
}

const INSIGHT = /nextjs\.org\/docs\/messages\//u

export const openWorkspace = async ({
  db,
  databaseUrl,
  members,
  production,
  debug,
  onClose,
  report,
  trace,
  callerHandlesSignals = false,
}) => {
  const dir = await mkdtemp(path.join(tmpdir(), 't-board-web-'))
  const cleanup = [
    async () => {
      await rm(dir, { recursive: true, force: true })
    },
  ]
  onClose(async () => {
    const failures = await closeAll(cleanup)
    if (failures.length) {
      throw new AggregateError(failures, 'Failed to close test workspace')
    }
  })
  await Array.fromAsync(members, async (handle) => await createMember(db, handle, { manager: handle === ADMINISTRATOR }))
  const mailbox = await openMailbox({ after: (close) => cleanup.push(close) })
  const port = await openPort()
  const origin = `http://localhost:${port}`
  const env = {
    ...process.env,
    ...localEnvironment({ origin, mail: mailbox.env }),
    DATABASE_URL: databaseUrl,
    NODE_ENV: production ? 'production' : 'development',
    NEXT_TELEMETRY_DISABLED: '1',
    ...(production ? { EXPOSE_TESTING_API: '1', EVE_NEXT_PRODUCTION_ORIGIN: origin } : {}),
    BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
    ADMIN_EMAIL: `${ADMINISTRATOR}@example.test`,
    BOARD_NAME: 'web-test',
  }
  const vbPort = await openPortExcept(port)
  await serve('@vercel/board', 'vb', ['serve', '--dir', dir, '--no-open', '--no-inspect'], vbPort, { env, debug, cleanup })
  env.BOARD_URL = `http://${host}:${vbPort}/api/board`
  const output = production ? undefined : []
  await serve('next', 'next', [production ? 'start' : 'dev', '--hostname', host], port, { env, debug, cleanup, output })
  const insights = () => {
    const lines = (output ?? []).join('').split('\n')
    return lines.flatMap((line, index) => {
      if (!INSIGHT.test(line)) {
        return []
      }
      const route = lines.slice(Math.max(0, index - 20), index).findLast((previous) => previous.includes('Route "'))
      return [
        [route, line]
          .filter(Boolean)
          .map((part) => part.trim())
          .join(' '),
      ]
    })
  }

  const { CHROMIUM_PATH } = process.env
  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH === '' ? undefined : CHROMIUM_PATH,
    handleSIGHUP: !callerHandlesSignals,
    handleSIGINT: !callerHandlesSignals,
    handleSIGTERM: !callerHandlesSignals,
  })
  cleanup.push(async () => {
    await Promise.all(
      browser.contexts().map(async (context) => {
        await context.close()
      })
    )
    await browser.close()
  })
  if (trace) {
    cleanup.push(async () => {
      if (trace.keep()) {
        await saveTraces(browser.contexts(), trace)
      }
    })
  }
  const errors = []
  const openPage = async (options = {}) => {
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 940 }, locale: 'it-IT', ...options })
    context.setDefaultTimeout(20_000)
    context.setDefaultNavigationTimeout(60_000)
    context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))
    context.on('response', (response) => {
      if (response.status() >= 400) {
        report?.({ url: response.url(), status: response.status() })
      }
    })
    if (trace) {
      await context.tracing.start({ screenshots: true, snapshots: true })
    }
    return await context.newPage()
  }
  const requestCode = async (page, email) => {
    assert.equal(await page.locator('input[type="password"]').count(), 0)
    if (await page.locator('#email').isEditable()) {
      await page.locator('#email').fill(email)
    } else {
      assert.equal(await page.locator('#email').inputValue(), email)
    }
    const request = page.getByRole('button', { name: 'Invia il codice', exact: true })
    const [response] = await Promise.all([
      page.waitForResponse((candidate) => candidate.url().endsWith('/api/auth/email-otp/send-verification-otp')),
      request.click(),
    ])
    if (response.status() === 429) {
      assert.ok(production && Number(response.headers()['x-retry-after']) > 0)
      await page.getByRole('button', { name: /Riprova tra \d+ s/u }).waitFor()
      await request.click({ timeout: 75_000 })
    } else {
      assert.equal(response.status(), 200)
    }
    await page.locator('#otp').waitFor()
    assert.equal(await page.locator('#otp').getAttribute('autocomplete'), 'one-time-code')
    return await mailbox.receiveCode(email)
  }
  const enterCode = async (page, handle) => {
    const code = await requestCode(page, `${handle}@example.test`)
    await page.locator('#otp').fill(code)
    await page.getByRole('button', { name: /^(?:Accedi|Verifica e continua)$/u }).click()
  }
  const receiveInvite = async (email, inviter) => {
    const invitation = await mailbox.receive(email)
    if (inviter) {
      assert.ok(invitation.text.includes(inviter))
    }
    const link = invitation.text.match(/https?:\/\/[^\s]+\/sign-up\?invite=[\w-]+/u)?.[0]
    assert.ok(link && invitation.html.includes(link) && link.startsWith(`${origin}/`))
    return link
  }
  const signIn = async (handle, options) => {
    const page = await openPage(options)
    await page.goto('/sign-in')
    await enterCode(page, handle)
    await page.waitForURL('**/c/generale', { timeout: 25_000 })
    await page.getByRole('heading', { name: 'generale' }).first().waitFor()
    return page
  }
  return {
    origin,
    boardUrl: env.BOARD_URL,
    openPage,
    mailbox,
    receiveInvite,
    requestCode,
    enterCode,
    signIn,
    errors,
    insights,
    cleanup,
  }
}
