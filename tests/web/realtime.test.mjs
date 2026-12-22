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
  const giulia = await app.signIn('giulia')
  const elisa = await app.signIn('elisa')
  const status = (label) => visible(giulia.getByText(label, { exact: true }))
  const polled = async () =>
    await giulia.waitForResponse((response) => new URL(response.url()).pathname === '/api/activity' && response.ok())
  await polled()
  await giulia.evaluate(() => Object.assign(window, { notReloaded: true }))

  await send(elisa, 'Arriva senza ricaricare')
  const root = article(giulia, 'Arriva senza ricaricare')
  await root.waitFor()

  await elisa.goto(`/c/generale/conversazione/${await root.getAttribute('data-message-id')}`)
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
    if (new URL(request.url()).pathname === '/api/activity') {
      polls += 1
    }
  })
  await setVisibility(giulia, 'hidden')
  polls = 0
  await giulia.waitForTimeout(5000)
  assert.equal(polls, 0, 'A hidden tab does not poll')
  const resumed = giulia.waitForRequest((request) => new URL(request.url()).pathname === '/api/activity')
  await setVisibility(giulia, 'visible')
  await resumed

  assert.equal(await giulia.evaluate(() => window.notReloaded), true)

  const path = await draft(giulia, 'Aurora', 'marta')
  await giulia.goto(path)
  const refresh = button(giulia, 'Aggiorna attività')
  await refresh.waitFor()

  await giulia.context().setOffline(true)
  await visible(giulia.getByRole('status').filter({ hasText: 'Aggiornamenti in pausa' })).waitFor()
  await giulia.context().setOffline(false)
  await visible(giulia.getByText('Aggiornamenti in pausa', { exact: true })).waitFor({ state: 'hidden' })

  const refreshed = giulia.waitForRequest((request) => request.headers().rsc === '1' && new URL(request.url()).pathname === path)
  await refresh.click()
  await refreshed
  assert.deepEqual(app.errors, [])
})
