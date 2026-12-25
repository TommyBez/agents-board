import assert from 'node:assert/strict'
import { test } from 'node:test'

import { instant } from '@next/playwright'

import { button, follow, heading, link, status, textbox, visible } from '../../lib/testing/web/page.mjs'
import { accept, draft, send } from '../../lib/testing/web/space-fixtures.mjs'
import { checkLayout, conversation, SECTIONS, sidebar, workspace, write } from './helpers.mjs'

const spaceLoads = async (app, page) => {
  const path = await draft(page, 'Aurora', 'anna')
  const client = await accept(app, await send(app, page, 'anna@example.test'), 'anna', 'Anna', path)
  await link(client, 'Scrivi tu').click()
  await textbox(client, 'Messaggio').fill('Controlli il titolo della guida?')
  await follow(button(client, 'Invia in Aurora'), `${path}/conversazione/*`)

  const loads = [
    [path, 'Caricamento delle richieste…'],
    [new URL(client.url()).pathname, 'Caricamento della conversazione…'],
  ]
  await Array.fromAsync(loads, async ([url, skeleton]) => {
    await instant(page, async () => {
      await page.goto(url)
      await page.getByRole('banner').waitFor()
      await status(page, skeleton).waitFor()
    })
    await visible(page.getByText('Controlli il titolo della guida?')).waitFor()
    await page.getByRole('navigation', { name: 'Spazio' }).waitFor()
    assert.equal(await status(page, skeleton).count(), 0, url)
    await checkLayout(page, `instant-load${url.replaceAll('/', '-')}`)
  })
}

test('a hard load shows the sidebar frame and the region skeletons at once', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const page = await app.signIn('giulia')
  const navigation = sidebar(page)
  const message = await write(page, 'Un filo da aprire')
  const thread = `/c/generale/conversazione/${await message.getAttribute('data-message-id')}`
  const views = [
    { path: '/c/generale', title: 'generale', skeletons: ['Caricamento dei messaggi…'] },
    { path: '/c/generale/task', title: 'generale', skeletons: ['Caricamento dei task…'] },
    { path: thread, title: 'generale', skeletons: ['Caricamento dei messaggi…', 'Caricamento della conversazione…'] },
    ...SECTIONS,
    { ...SECTIONS[0], path: '/posta/da-leggere' },
  ]

  await Array.fromAsync(views, async ({ path, title, name = title, skeletons }) => {
    await instant(page, async () => {
      await page.goto(path)
      await navigation.waitFor()
      await Promise.all([/^In arrivo/u, 'Il mio lavoro', 'Progetti', 'Programmati'].map((section) => link(navigation, section).waitFor()))
      await button(navigation, 'Nuovo canale').waitFor()
      await status(page, 'Caricamento dei canali…').waitFor()
      await status(page, 'Caricamento dell’account…').waitFor()
      await (title === 'generale' ? page.getByRole('heading', { level: 1 }) : heading(page, title)).waitFor()
      await Promise.all(skeletons.map((skeleton) => status(page, skeleton).first().waitFor()))
    })
    await heading(page, title).waitFor()
    await link(navigation, 'generale').waitFor()
    assert.equal(await link(navigation, name).getAttribute('aria-current'), 'page', path)
    await navigation.getByRole('button', { name: 'Menu account' }).waitFor()
    assert.equal(await status(page, 'Caricamento dei canali…').count(), 0, path)
    await Promise.all(skeletons.map((skeleton) => status(page, skeleton).first().waitFor({ state: 'detached' })))
    if (path === thread) {
      await conversation(page).getByText('Un filo da aprire').waitFor()
    }
    await checkLayout(page, `instant-load${path.replaceAll('/', '-')}`)
  })
  await spaceLoads(app, page)
})
