import assert from 'node:assert/strict'
import { test } from 'node:test'

import { article, button, textbox, visible } from '../../lib/testing/web/page.mjs'
import { draft } from '../../lib/testing/web/space-fixtures.mjs'
import { workspace, write } from './helpers.mjs'

const pollsActivity = (message) => new URL(message.url()).pathname === '/api/activity'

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
  const paused = giulia.getByText('Riconnessione…', { exact: true })
  const activity = (text) => giulia.getByRole('status').filter({ hasText: text })
  const polled = async () => await giulia.waitForResponse((response) => pollsActivity(response) && response.ok())
  await polled()
  await giulia.evaluate(() => Object.assign(window, { notReloaded: true }))

  await write(elisa, 'Arriva senza ricaricare')
  const root = article(giulia, 'Arriva senza ricaricare')
  const id = await root.getAttribute('data-message-id')

  await elisa.goto(`/c/generale/conversazione/${id}`)
  await textbox(elisa, 'Rispondi nella conversazione…').fill('Sto per rispondere')
  await activity(/elisa.* sta scrivendo…/u).waitFor()

  const dev = app.board.as('dev')
  await dev.typing(id)
  await activity('Dev sta lavorando…').waitFor()
  await dev.typing(id, 'Legge typing.tsx')
  await activity('Dev · Legge typing.tsx').waitFor()
  await dev.reply(id, 'Ho finito')
  await activity('Dev').waitFor({ state: 'hidden' })

  await giulia.context().setOffline(true)
  await paused.waitFor()
  await write(elisa, 'Scritto mentre eri offline')
  const reconnected = polled()
  await giulia.context().setOffline(false)
  await reconnected
  await paused.waitFor({ state: 'hidden' })
  await article(giulia, 'Scritto mentre eri offline').waitFor()

  let polls = 0
  giulia.on('request', (request) => {
    if (pollsActivity(request)) {
      polls += 1
    }
  })
  await setVisibility(giulia, 'hidden')
  polls = 0
  await giulia.waitForTimeout(5000)
  assert.equal(polls, 0, 'A hidden tab does not poll')
  const resumed = giulia.waitForRequest(pollsActivity)
  await setVisibility(giulia, 'visible')
  await resumed

  assert.equal(await giulia.evaluate(() => window.notReloaded), true)

  const path = await draft(giulia, 'Aurora', 'marta')
  await giulia.goto(path)
  const refresh = button(giulia, 'Aggiorna attività')
  await refresh.waitFor()

  await giulia.context().setOffline(true)
  await activity('Aggiornamenti in pausa').waitFor()
  await giulia.context().setOffline(false)
  await visible(giulia.getByText('Aggiornamenti in pausa', { exact: true })).waitFor({ state: 'hidden' })

  const refreshed = giulia.waitForRequest((request) => request.headers().rsc === '1' && new URL(request.url()).pathname === path)
  await refresh.click()
  await refreshed
})
