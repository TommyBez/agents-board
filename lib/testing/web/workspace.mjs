import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { chromium } from 'playwright-core'

import { closeAll } from '../cleanup.mjs'
import { localEnvironment } from '../environment.mjs'
import { openPort } from '../local-port.mjs'
import { mailbox as openMailbox } from '../resend.mjs'
import { serve, serveBoard } from '../serve.mjs'
import { createMember } from '../workspace.mjs'

const ADMINISTRATOR = 'giulia'
const host = '127.0.0.1'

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
  env.BOARD_URL = await serveBoard(dir, port, { env, debug, cleanup })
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
  let visitor = 0
  const openPage = async (options = {}) => {
    visitor += 1
    const context = await browser.newContext({
      baseURL: origin,
      viewport: { width: 1440, height: 940 },
      locale: 'it-IT',
      extraHTTPHeaders: { 'X-Forwarded-For': `192.0.2.${visitor}` },
      ...options,
    })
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
    assert.equal(response.status(), 200)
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
    const link = invitation.text.match(/https?:\/\/[^\s]+\/invite\?token=[\w-]+/u)?.[0]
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
  const memberPage = async (handle) => {
    const page = await openPage({ reducedMotion: 'reduce' })
    const email = `${handle}@example.test`
    const post = async (endpoint, data) => {
      const response = await page.request.post(`/api/auth/${endpoint}`, { headers: { origin }, data: { email, ...data } })
      assert.equal(response.status(), 200)
    }
    await post('email-otp/send-verification-otp', { type: 'sign-in' })
    await post('sign-in/email-otp', { otp: await mailbox.receiveCode(email) })
    return page
  }
  const openInterno = async (handle) => {
    const page = await memberPage(handle)
    await page.goto('/spazi/interno/c/generale')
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
    memberPage,
    openInterno,
    errors,
    insights,
    cleanup,
  }
}
