import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'

import { visible, workspace } from './helpers.mjs'

const PAGE_SIZE = 25

const button = (page, name) => visible(page.getByRole('button', { name, exact: true })).first()
const focusReturnsTo = async (trigger) => {
  await trigger.page().waitForFunction((element) => document.activeElement === element, await trigger.elementHandle())
}

const palette = (page) => {
  const dialog = page.getByRole('dialog', { name: 'Search T-Board' })
  return {
    dialog,
    input: dialog.getByRole('combobox', { name: 'Search T-Board' }),
    results: dialog.getByRole('option').filter({ hasText: 'Comet note' }),
  }
}

test('search pages through messages, follows its scope and opens a result', { timeout: 420_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  process.env.BOARD_URL = app.boardUrl
  const author = board({}).as('giulia')
  const notes = Array.from({ length: PAGE_SIZE }, (_, index) => `Comet note ${index + 1}`)
  await Promise.all(notes.map(async (text) => await author.post('general', { text, noSync: true })))
  const page = await app.openInternal('giulia')
  const last = `Comet note ${PAGE_SIZE + 1}`
  await visible(page.getByRole('textbox', { name: 'Write in #general…' })).fill(last)
  await button(page, 'Send').click()
  await Promise.all(
    [...notes, last].map(async (text) => {
      await visible(page.getByText(text, { exact: true }))
        .first()
        .waitFor()
    })
  )

  await page.keyboard.press('ControlOrMeta+k')
  const search = palette(page)
  await search.input.fill('comet')
  await search.results.nth(PAGE_SIZE - 1).waitFor()
  assert.equal(await search.results.count(), PAGE_SIZE)
  await search.dialog.getByRole('button', { name: 'More results', exact: true }).click()
  await search.results.nth(PAGE_SIZE).waitFor()
  assert.equal(await search.results.count(), PAGE_SIZE + 1)

  await search.results.filter({ hasText: `Comet note ${PAGE_SIZE + 1}` }).hover()
  await search.input.press('Enter')
  await page.waitForURL(
    (url) => /^\/spaces\/internal\/c\/general\/conversation\/[^/]+$/u.test(url.pathname) && url.searchParams.get('find') === 'comet'
  )
  await search.dialog.waitFor({ state: 'detached' })
  const panel = page.getByRole('region', { name: 'Conversation' })
  assert.equal(await panel.getByRole('searchbox', { name: 'Search in conversation' }).inputValue(), 'comet')
  await panel.locator('mark').filter({ hasText: 'comet' }).first().waitFor()
  await visible(panel.getByText(`Comet note ${PAGE_SIZE + 1}`))
    .first()
    .waitFor()

  await page.getByRole('button', { name: 'New channel', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Channel name').fill('empty')
  await page.getByRole('dialog').getByRole('button', { name: 'Create channel', exact: true }).click()
  await page.waitForURL((url) => url.pathname === '/spaces/internal/c/empty')

  await button(page, 'Search in channel').click()
  assert.equal(await search.input.getAttribute('placeholder'), 'Search in #empty…')
  await search.input.fill('comet')
  await search.dialog.getByText('No messages found.', { exact: true }).waitFor()
  assert.equal(await search.results.count(), 0)
  await search.dialog.getByRole('combobox', { name: 'Where to search' }).click()
  await page.getByRole('option', { name: 'All channels', exact: true }).click()
  assert.equal(await search.input.getAttribute('placeholder'), 'Search messages, channels, people…')
  await search.results.first().waitFor()

  await search.input.fill('@giu')
  await search.dialog.getByRole('option', { name: /@giulia/u }).waitFor()
  assert.equal(await search.dialog.getByRole('option', { name: /^general$/u }).count(), 0)
  assert.equal(await search.dialog.getByRole('option', { name: 'Inbox' }).count(), 0)

  await search.input.fill('#gen')
  await search.dialog.getByRole('option', { name: /^general$/u }).waitFor()
  assert.equal(await search.dialog.getByRole('option', { name: /@giulia/u }).count(), 0)
  assert.equal(await search.dialog.getByRole('option', { name: 'Inbox' }).count(), 0)

  await search.input.fill('comet')
  await search.results.first().waitFor()

  await search.input.press('Escape')
  assert.equal(await search.input.inputValue(), '')
  await search.input.press('Escape')
  await search.dialog.waitFor({ state: 'hidden' })
  await focusReturnsTo(button(page, 'Search in channel'))

  await page.keyboard.press('ControlOrMeta+Shift+Enter')
  const composer = page.getByRole('dialog', { name: 'New task' })
  await composer.waitFor()
  await page.keyboard.press('ControlOrMeta+k')
  await page.waitForTimeout(300)
  assert.equal(await search.dialog.count(), 0)
  await composer.getByRole('button', { name: 'Cancel', exact: true }).click()
  await composer.waitFor({ state: 'hidden' })

  await page.keyboard.press('ControlOrMeta+k')
  await search.dialog.getByRole('combobox', { name: 'Where to search' }).click()
  await page.getByRole('option', { name: '#general', exact: true }).click()
  await search.input.fill('new')
  await search.dialog.getByRole('option', { name: 'New task' }).click()
  await composer.waitFor()
  assert.match(await composer.getByRole('combobox', { name: 'Channel' }).textContent(), /general/u)
  await composer.getByRole('button', { name: 'Cancel', exact: true }).click()

  await visible(page.getByRole('link', { name: 'Inbox' })).click()
  await page.waitForURL((url) => url.pathname === '/spaces/internal/inbox')
  await button(page, 'Search').click()
  await search.input.fill('comet')
  await search.results.first().waitFor()
  await search.dialog.getByRole('button', { name: 'Close search', exact: true }).click()
  await search.dialog.waitFor({ state: 'hidden' })
  await focusReturnsTo(button(page, 'Search'))
  assert.deepEqual(app.errors, [])
})
