import assert from 'node:assert/strict'
import { test } from 'node:test'

import { button, closeWith, dialog, follow, heading, link } from '../../lib/testing/web/page.mjs'
import { checkLayout, conversation, SECTIONS, sidebar, workspace, write } from './helpers.mjs'

const coversItsBox = (panel) => {
  const { left, top, width, height } = panel.getBoundingClientRect()
  const steps = Array.from({ length: 19 }, (_, index) => (index + 1) / 20)
  return steps.every((x) => steps.every((y) => panel.contains(document.elementFromPoint(left + width * x, top + height * y))))
}

test('on a phone the sidebar is a drawer and a thread covers the list', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const page = await app.signIn('giulia', { viewport: { width: 390, height: 844 }, hasTouch: true })
  const navigation = sidebar(page)
  const visit = async (name, path) => {
    await button(page, 'Apri navigazione').click()
    await follow(link(navigation, name), path)
    await navigation.waitFor({ state: 'hidden' })
    await heading(page, name).waitFor()
  }

  assert.equal(await navigation.isVisible(), false)
  await visit('Il mio lavoro', '/lavoro')

  await button(page, 'Apri navigazione').click()
  await closeWith(navigation, 'Chiudi navigazione')

  await visit('generale', '/c/generale')

  await button(page, 'Apri navigazione').click()
  await button(navigation, 'Cerca').click()
  const search = dialog(page, 'Cerca in T-Board').getByPlaceholder('Cerca messaggi, canali, persone…')
  await search.fill('Il mio')
  await search.press('Enter')
  await page.waitForURL('/lavoro')
  await heading(page, 'Il mio lavoro').waitFor()
  await navigation.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('#sidebar').evaluate((node) => node.matches(':popover-open')), false)
  await visit('generale', '/c/generale')

  const message = await write(page, 'Dal telefono')
  const id = await message.getAttribute('data-message-id')
  assert.equal(await message.getByRole('button', { name: 'Aggiungi reazione' }).count(), 0)
  await button(message, 'Altre azioni').click()
  await page.getByRole('menu').getByRole('group', { name: 'Reazioni' }).waitFor()
  await follow(page.getByRole('menuitem', { name: 'Rispondi' }), `/c/generale/conversazione/${id}`)
  const panel = conversation(page)
  await panel.waitFor()
  assert.deepEqual(await panel.boundingBox(), { x: 0, y: 0, width: 390, height: 844 })
  assert.equal(await panel.evaluate(coversItsBox), true, 'nothing of the list shows above the thread')

  await follow(link(page, 'Chiudi conversazione'), '/c/generale')
  await panel.waitFor({ state: 'hidden' })
  await message.waitFor()
  await heading(page, 'generale').waitFor()

  const channel = ['/c/generale', `/c/generale/conversazione/${id}`, '/c/generale/task'].map((path) => ({ path, title: 'generale' }))
  const own = { path: '/persone/giulia', title: /^Task di /u }
  await Array.fromAsync([...channel, ...SECTIONS, own], async ({ path, title }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(path)
    await heading(page, title).waitFor()
    await checkLayout(page, `mobile${path.replace(id, 'aperta').replaceAll('/', '-')}`)
  })
})
