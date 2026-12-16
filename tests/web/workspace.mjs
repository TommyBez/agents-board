import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { openPort } from '../../lib/testing/local-port.mjs'
import { mailbox as openMailbox } from '../../lib/testing/resend.mjs'
import { createMember } from '../../lib/testing/workspace.mjs'

const require = createRequire(import.meta.url)
const host = '127.0.0.1'

async function serve(pkg, name, args, port, env, cleanup) {
  const manifest = require.resolve(`${pkg}/package.json`)
  const bin = join(dirname(manifest), require(manifest).bin[name])
  const server = spawn(process.execPath, [bin, ...args, '--port', String(port)], {
    env,
    stdio: process.env.TEST_WEB_DEBUG ? 'inherit' : 'ignore',
  })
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

export async function workspace(t, db, members = ['giulia', 'elisa']) {
  assert(
    process.env.TEST_DATABASE_URL && new URL(process.env.DATABASE_URL).searchParams.get('options')?.startsWith('-c search_path=t_board_test_'),
  )
  const dir = await mkdtemp(join(tmpdir(), 't-board-web-'))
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
  for (const handle of members) await createMember(db, handle)
  const mailbox = await openMailbox(t)
  const port = await openPort()
  const origin = `http://localhost:${port}`
  const production = process.env.TEST_WEB_PRODUCTION === '1'
  const env = {
    ...process.env,
    NODE_ENV: production ? 'production' : 'development',
    NEXT_TELEMETRY_DISABLED: '1',
    TBOARD_TEST_WORKSPACE: '1',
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
    VERIFICATION_IP_RATE_LIMIT_ID: '',
    VERIFICATION_EMAIL_RATE_LIMIT_ID: '',
    INVITE_REQUEST_RATE_LIMIT_ID: '',
    ADMIN_ACCESS_RATE_LIMIT_ID: '',
    ...mailbox.env,
    EMAIL_FROM: 'T-Board <no-reply@example.test>',
  }
  let vbPort = await openPort()
  while (port === vbPort) vbPort = await openPort()
  await serve('@vercel/board', 'vb', ['serve', '--dir', dir, '--no-open', '--no-inspect'], vbPort, { ...env, BOARD_URL: '' }, cleanup)
  env.BOARD_URL = `http://${host}:${vbPort}/api/board`
  await serve('next', 'next', [production ? 'start' : 'dev', '--hostname', host], port, env, cleanup)

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  cleanup.push(() => browser.close())
  const errors = []
  async function openPage() {
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 940 }, locale: 'it-IT' })
    context.setDefaultTimeout(20_000)
    context.setDefaultNavigationTimeout(60_000)
    context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))
    context.on('response', (response) => {
      if (response.status() >= 400) t.diagnostic(`${new URL(response.url()).pathname} returned ${response.status()}`)
    })
    return context.newPage()
  }
  async function receiveCode(email) {
    const message = await mailbox.receive(email)
    const code = message.text.match(/^([0-9]{6})$/m)?.[1]
    assert.ok(code && message.html.includes(code) && !message.subject.includes(code))
    return code
  }
  async function requestCode(page, email) {
    assert.equal(await page.locator('input[type="password"]').count(), 0)
    if (await page.locator('#email').isEditable()) await page.locator('#email').fill(email)
    else assert.equal(await page.locator('#email').inputValue(), email)
    const request = page.getByRole('button', { name: 'Invia il codice', exact: true })
    const [response] = await Promise.all([
      page.waitForResponse((response) => response.url().endsWith('/api/auth/email-otp/send-verification-otp')),
      request.click(),
    ])
    if (response.status() === 429) {
      assert.ok(production && Number(response.headers()['x-retry-after']) > 0)
      await page.getByRole('button', { name: /Riprova tra \d+ s/ }).waitFor()
      await request.click({ timeout: 75_000 })
    } else assert.equal(response.status(), 200)
    await page.locator('#otp').waitFor()
    assert.equal(await page.locator('#otp').getAttribute('autocomplete'), 'one-time-code')
    return receiveCode(email)
  }
  async function enterCode(page, handle) {
    const code = await requestCode(page, `${handle}@example.test`)
    await page.locator('#otp').fill(code)
    await page.getByRole('button', { name: /^(Accedi|Verifica e continua)$/ }).click()
  }
  async function receiveInvite(email, inviter) {
    const invitation = await mailbox.receive(email)
    if (inviter) assert.ok(invitation.text.includes(inviter))
    const link = invitation.text.match(/https?:\/\/[^\s]+\/sign-up\?invite=[\w-]+/)?.[0]
    assert.ok(link && invitation.html.includes(link) && link.startsWith(origin + '/'))
    return link
  }
  async function signIn(handle) {
    const page = await openPage()
    await page.goto('/sign-in')
    await enterCode(page, handle)
    await page.waitForURL('**/c/generale', { timeout: 25_000 })
    await page.getByRole('heading', { name: 'generale' }).first().waitFor()
    return page
  }
  return { origin, openPage, mailbox, receiveInvite, receiveCode, requestCode, enterCode, signIn, errors, cleanup }
}
