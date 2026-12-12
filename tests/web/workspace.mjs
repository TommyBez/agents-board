import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createConnection, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { hashPassword } from 'better-auth/crypto'
import { chromium } from 'playwright-core'
import { createMember } from '../../lib/testing/workspace.mjs'

const require = createRequire(import.meta.url)
const host = '127.0.0.1'

async function openPort() {
  const server = createServer().listen(0, host)
  await once(server, 'listening')
  const { port } = server.address()
  await new Promise((resolve) => server.close(resolve))
  return port
}

async function serve(pkg, name, args, port, env, cleanup) {
  const manifest = require.resolve(`${pkg}/package.json`)
  const bin = join(dirname(manifest), require(manifest).bin[name])
  const server = spawn(process.execPath, [bin, ...args, '--port', String(port)], { env, stdio: 'ignore' })
  cleanup.push(async () => {
    if (server.exitCode !== null || server.signalCode !== null) return
    const exited = once(server, 'exit', { signal: AbortSignal.timeout(8_000) })
    server.kill('SIGTERM')
    try {
      await exited
    } catch {
      if (server.exitCode === null && server.signalCode === null) server.kill('SIGKILL')
    }
  })
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline && server.exitCode === null && server.signalCode === null) {
    const socket = createConnection({ port, host })
    try {
      await once(socket, 'connect')
      return
    } catch {
      await delay(100)
    } finally {
      socket.destroy()
    }
  }
  throw new Error(`${name} failed to start. Check for an existing dev server and the local build.`)
}

export async function workspace(t, db) {
  assert(
    process.env.TEST_DATABASE_URL &&
      new URL(process.env.DATABASE_URL).searchParams.get('options')?.startsWith('-c search_path=bacheca_test_'),
  )
  const dir = await mkdtemp(join(tmpdir(), 'bacheca-web-'))
  const cleanup = [() => rm(dir, { recursive: true, force: true })]
  t.after(async () => {
    const failures = []
    for (const close of cleanup.reverse()) {
      try {
        await close()
      } catch (error) {
        failures.push(error)
      }
    }
    if (failures.length) throw new AggregateError(failures, 'Failed to close test workspace')
  })
  const password = randomBytes(24).toString('hex')
  const hash = await hashPassword(password)
  for (const handle of ['giulia', 'elisa']) {
    const id = await createMember(db, handle)
    await db.query('INSERT INTO account (id, "userId", "accountId", "providerId", password) VALUES ($1, $1, $1, $2, $3)', [
      id,
      'credential',
      hash,
    ])
  }
  const port = await openPort()
  const origin = `http://localhost:${port}`
  const production = process.env.TEST_WEB_PRODUCTION === '1'
  const env = {
    ...process.env,
    NODE_ENV: production ? 'production' : 'development',
    NEXT_TELEMETRY_DISABLED: '1',
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
    MCP_RESOURCE_URL: origin + '/api/mcp',
    ADMIN_EMAIL: 'giulia@example.test',
    BOARD_NAME: 'web-test',
    BOARD_TOKEN: '',
    BOARD_PROFILE: '',
    VERCEL_QUEUE_BASE_URL: '',
    VERCEL_QUEUE_TOKEN: '',
    VERCEL: '',
    VERCEL_OIDC_TOKEN: '',
    VERCEL_URL: '',
    VERCEL_PROJECT_PRODUCTION_URL: '',
    RESEND_API_KEY: '',
  }
  let vbPort = await openPort()
  while (port === vbPort) vbPort = await openPort()
  await serve('@vercel/board', 'vb', ['serve', '--dir', dir, '--no-open', '--no-inspect'], vbPort, { ...env, BOARD_URL: '' }, cleanup)
  env.BOARD_URL = `http://${host}:${vbPort}/api/board`
  await serve('next', 'next', [production ? 'start' : 'dev', '--hostname', host], port, env, cleanup)

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  cleanup.push(() => browser.close())
  const errors = []
  async function signIn(handle) {
    const page = await browser.newPage({ baseURL: origin, viewport: { width: 1440, height: 940 }, locale: 'it-IT' })
    page.setDefaultTimeout(20_000)
    page.setDefaultNavigationTimeout(60_000)
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('response', (response) => {
      if (response.status() >= 400) t.diagnostic(`${new URL(response.url()).pathname} returned ${response.status()}`)
    })
    await page.goto('/sign-in')
    await page.locator('#email').fill(`${handle}@example.test`)
    await page.locator('#password').fill(password)
    await page.getByRole('button', { name: 'Accedi', exact: true }).click()
    await page.waitForURL('**/c/generale', { timeout: 25_000 })
    await page.getByRole('heading', { name: 'generale' }).first().waitFor()
    return page
  }
  return { origin, signIn, errors, cleanup }
}
