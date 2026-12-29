import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'

import { draft } from '../../lib/testing/web/space-fixtures.mjs'
import { visible, workspace } from './helpers.mjs'

const article = (page, text) => visible(page.getByRole('article').filter({ hasText: text })).first()
const button = (page, name) => visible(page.getByRole('button', { name, exact: true })).first()

const send = async (page, text) => {
  await visible(page.getByRole('textbox', { name: 'Scrivi in #generale…' })).fill(text)
  await button(page, 'Invia').click()
  await article(page, text).waitFor()
}

const setVisibility = async (page, state) => {
  await page.evaluate((visibility) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
    document.dispatchEvent(new Event('visibilitychange'))
  }, state)
}

test('messages, typing, reconnection and space updates reach the viewer without a reload', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const giulia = await app.openPage()
  const status = (label) => visible(giulia.getByText(label, { exact: true }))
  const polled = async (space = '/spazi/interno') =>
    await giulia.waitForResponse((response) => new URL(response.url()).pathname === `/api${space}/activity` && response.ok())
  await giulia.clock.install()
  await giulia.goto('/sign-in')
  const [elisa] = await Promise.all([app.signIn('elisa'), polled(), app.enterCode(giulia, 'giulia')])
  await giulia.waitForURL('**/c/generale')
  await giulia.getByRole('heading', { name: 'generale' }).first().waitFor()
  await giulia.evaluate(() => Object.assign(window, { notReloaded: true }))

  await send(elisa, 'Arriva senza ricaricare')
  const root = article(giulia, 'Arriva senza ricaricare')
  await root.waitFor()

  await elisa.goto(`/spazi/interno/c/generale/conversazione/${await root.getAttribute('data-message-id')}`)
  await visible(elisa.getByRole('textbox', { name: 'Rispondi nella conversazione…' })).fill('Sto per rispondere')
  await visible(giulia.getByRole('status').filter({ hasText: /elisa.* sta scrivendo…/u })).waitFor()

  process.env.BOARD_URL = app.boardUrl
  const dev = board({}).as('dev')
  const rootId = await root.getAttribute('data-message-id')
  const showsDev = async (text) => {
    await visible(giulia.getByRole('status').filter({ hasText: text })).waitFor()
  }
  await dev.typing(rootId)
  await showsDev('Dev sta lavorando…')
  await dev.typing(rootId, 'Legge typing.tsx')
  await showsDev('Dev · Legge typing.tsx')
  await dev.reply(rootId, 'Ho finito')
  await visible(giulia.getByRole('status').filter({ hasText: 'Dev' })).waitFor({ state: 'hidden' })

  await giulia.context().setOffline(true)
  await status('Riconnessione…').waitFor()
  await send(elisa, 'Scritto mentre eri offline')
  const reconnected = polled()
  await giulia.context().setOffline(false)
  await reconnected
  await status('Riconnessione…').waitFor({ state: 'hidden' })
  await article(giulia, 'Scritto mentre eri offline').waitFor()

  let polls = 0
  giulia.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/spazi/interno/activity') {
      polls += 1
    }
  })
  await setVisibility(giulia, 'hidden')
  polls = 0
  await giulia.clock.runFor(5000)
  assert.equal(polls, 0, 'A hidden tab does not poll')
  const resumed = giulia.waitForRequest((request) => new URL(request.url()).pathname === '/api/spazi/interno/activity')
  await setVisibility(giulia, 'visible')
  await resumed

  assert.equal(await giulia.evaluate(() => window.notReloaded), true)

  const path = await draft(giulia, 'Aurora')
  const polledThere = polled(path)
  await giulia.goto(`${path}/c/generale`)
  await polledThere
  await giulia.context().setOffline(true)
  await status('Riconnessione…').waitFor()
  await giulia.context().setOffline(false)
  await status('Riconnessione…').waitFor({ state: 'hidden' })
  assert.deepEqual(app.errors, [])
})
