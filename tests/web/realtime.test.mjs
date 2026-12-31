import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'

import { draft } from '../../lib/testing/web/space-fixtures.mjs'
import { visible, workspace } from './helpers.mjs'

const article = (page, text) => visible(page.getByRole('article').filter({ hasText: text })).first()
const button = (page, name) => visible(page.getByRole('button', { name, exact: true })).first()

const send = async (page, text) => {
  await visible(page.getByRole('textbox', { name: 'Write in #general…' })).fill(text)
  await button(page, 'Send').click()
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
  const [giulia, elisa] = await Promise.all([app.memberPage('giulia'), app.openInternal('elisa')])
  const status = (label) => visible(giulia.getByText(label, { exact: true }))
  const polled = async (space = '/spaces/internal') =>
    await giulia.waitForResponse((response) => new URL(response.url()).pathname === `/api${space}/activity` && response.ok())
  await giulia.clock.install()
  await Promise.all([polled(), giulia.goto('/spaces/internal/c/general')])
  await giulia.waitForURL('**/c/general')
  await giulia.getByRole('heading', { name: 'general' }).first().waitFor()
  await giulia.evaluate(() => Object.assign(window, { notReloaded: true }))

  await send(elisa, 'It arrives without reloading')
  const root = article(giulia, 'It arrives without reloading')
  await root.waitFor()

  await elisa.goto(`/spaces/internal/c/general/conversation/${await root.getAttribute('data-message-id')}`)
  await visible(elisa.getByRole('textbox', { name: 'Reply in the conversation…' })).fill('About to reply')
  await visible(giulia.getByRole('status').filter({ hasText: /elisa.* is typing…/u })).waitFor()

  process.env.BOARD_URL = app.boardUrl
  const dev = board({}).as('dev')
  const rootId = await root.getAttribute('data-message-id')
  const showsDev = async (text) => {
    await visible(giulia.getByRole('status').filter({ hasText: text })).waitFor()
  }
  await dev.typing(rootId)
  await showsDev('Dev is working…')
  await dev.typing(rootId, 'Reads typing.tsx')
  await showsDev('Dev · Reads typing.tsx')
  await dev.reply(rootId, 'Done')
  await visible(giulia.getByRole('status').filter({ hasText: 'Dev' })).waitFor({ state: 'hidden' })

  await giulia.context().setOffline(true)
  await status('Reconnecting…').waitFor()
  await send(elisa, 'Written while you were offline')
  const reconnected = polled()
  await giulia.context().setOffline(false)
  await reconnected
  await status('Reconnecting…').waitFor({ state: 'hidden' })
  await article(giulia, 'Written while you were offline').waitFor()

  let polls = 0
  giulia.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/spaces/internal/activity') {
      polls += 1
    }
  })
  await setVisibility(giulia, 'hidden')
  polls = 0
  await giulia.clock.runFor(5000)
  assert.equal(polls, 0, 'A hidden tab does not poll')
  const resumed = giulia.waitForRequest((request) => new URL(request.url()).pathname === '/api/spaces/internal/activity')
  await setVisibility(giulia, 'visible')
  await resumed

  assert.equal(await giulia.evaluate(() => window.notReloaded), true)

  const path = await draft(giulia, 'Aurora')
  const polledThere = polled(path)
  await giulia.goto(`${path}/c/general`)
  await polledThere
  await giulia.context().setOffline(true)
  await status('Reconnecting…').waitFor()
  await giulia.context().setOffline(false)
  await status('Reconnecting…').waitFor({ state: 'hidden' })
  assert.deepEqual(app.errors, [])
})
