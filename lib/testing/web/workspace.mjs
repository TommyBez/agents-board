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

import { board } from '@vercel/board'
import { chromium } from 'playwright-core'

import { testDatabase } from '../database.mjs'
import { localEnvironment } from '../environment.mjs'
import { localDatabase } from '../local-database.mjs'
import { openPort } from '../local-port.mjs'
import { mailbox as openMailbox } from '../resend.mjs'
import { createMember } from '../workspace.mjs'

const require = createRequire(import.meta.url)
const host = '127.0.0.1'

const running = (server) => server.exitCode === null && server.signalCode === null

const listens = async (server, port, deadline) => {
  const socket = createConnection({ port, host })
  try {
    await once(socket, 'connect')
    return true
  } catch {
    await delay(100)
  } finally {
    socket.destroy()
  }
  return Date.now() < deadline && running(server) && (await listens(server, port, deadline))
}

const serve = async (pkg, name, args, port, { debug, cleanup }) => {
  const manifest = require.resolve(`${pkg}/package.json`)
  const bin = path.join(path.dirname(manifest), require(manifest).bin[name])
  const server = spawn(process.execPath, [bin, ...args, '--port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] })
  const output = []
  for (const stream of [server.stdout, server.stderr]) {
    stream.setEncoding('utf-8')
    stream.on('data', (chunk) => {
      output.push(chunk)
      if (debug) {
        process.stderr.write(chunk)
      }
    })
  }
  cleanup.push(async () => {
    if (running(server)) {
      const exited = once(server, 'exit')
      server.kill('SIGTERM')
      await Promise.race([exited, delay(8000, undefined, { ref: false })])
      server.kill('SIGKILL')
    }
  })
  if (!(await listens(server, port, Date.now() + 30_000))) {
    throw new Error(`${name} failed to start. Check for an existing dev server and the local build.`)
  }
  return output
}

const insightsIn = (lines) =>
  lines.flatMap((line, index) => {
    const route = lines.slice(Math.max(0, index - 20), index).findLast((previous) => previous.includes('Route "')) ?? ''
    return /nextjs\.org\/docs\/messages\//u.test(line) ? `${route.trim()} ${line.trim()}`.trim() : []
  })

export const openWorkspace = async ({ cleanup, members, production, debug, report, trace, callerHandlesSignals = false }) => {
  const onClose = (close) => {
    cleanup.push(close)
  }
  process.env.TEST_DATABASE_URL = await localDatabase(onClose)
  const { db } = await testDatabase({ onClose })
  const dir = await mkdtemp(path.join(tmpdir(), 't-board-web-'))
  onClose(async () => {
    await rm(dir, { recursive: true, force: true })
  })
  await Array.fromAsync(members, async (handle) => await createMember(db, handle))
  const mailbox = await openMailbox({ after: onClose })
  const [port, boardPort] = await Promise.all([openPort(), openPort()])
  const origin = `http://localhost:${port}`
  Object.assign(process.env, localEnvironment({ origin, mail: mailbox.env }), {
    NODE_ENV: production ? 'production' : 'development',
    NEXT_TELEMETRY_DISABLED: '1',
    ...(production ? { EXPOSE_TESTING_API: '1', EVE_NEXT_PRODUCTION_ORIGIN: origin } : {}),
    BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
    ADMIN_EMAIL: 'giulia@example.test',
    BOARD_NAME: 'web-test',
  })
  await serve('@vercel/board', 'vb', ['serve', '--dir', dir, '--no-open', '--no-inspect'], boardPort, { debug, cleanup })
  process.env.BOARD_URL = `http://${host}:${boardPort}/api/board`
  const output = await serve('next', 'next', [production ? 'start' : 'dev', '--hostname', host], port, { debug, cleanup })

  const { CHROMIUM_PATH } = process.env
  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH === '' ? undefined : CHROMIUM_PATH,
    handleSIGHUP: !callerHandlesSignals,
    handleSIGINT: !callerHandlesSignals,
    handleSIGTERM: !callerHandlesSignals,
  })
  onClose(async () => {
    await Promise.all(
      browser.contexts().map(async (context) => {
        await context.close()
      })
    )
    await browser.close()
  })
  if (trace) {
    onClose(async () => {
      const contexts = trace.keep() ? browser.contexts() : []
      await Promise.all(
        contexts.map(async (context, index) => {
          const name = index === contexts.length - 1 ? trace.name : `${trace.name}-${index + 1}`
          await context.tracing.stop({ path: path.join(trace.dir, `${name}.zip`) })
        })
      )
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
  const enterCode = async (page, handle) => {
    const email = `${handle}@example.test`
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
    await page.locator('#otp').fill(await mailbox.receiveCode(email))
    await page.getByRole('button', { name: /^(?:Accedi|Verifica e continua)$/u }).click()
  }
  const receiveInvite = async (email, inviter) => {
    const invitation = await mailbox.receive(email)
    assert.ok(invitation.text.includes(inviter))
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
    db,
    board: board({}),
    origin,
    openPage,
    mailbox,
    receiveInvite,
    enterCode,
    signIn,
    errors,
    insights: () => (production ? [] : insightsIn(output.join('').split('\n'))),
    cleanup,
  }
}
