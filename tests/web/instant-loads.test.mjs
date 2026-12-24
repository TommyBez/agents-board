import assert from 'node:assert/strict'
import { test } from 'node:test'

import { instant } from '@next/playwright'

import { accept, button, draft, send } from '../../lib/testing/web/space-fixtures.mjs'
import { checkLayout, db, visible, workspace } from './helpers.mjs'

const VIEWS = (thread) => [
  { path: '/c/generale', link: 'generale', skeletons: ['Caricamento dei messaggi…'], heading: 'generale' },
  { path: '/c/generale/task', link: 'generale', skeletons: ['Caricamento dei task…'], heading: 'generale' },
  {
    path: `/c/generale/conversazione/${thread}`,
    link: 'generale',
    skeletons: ['Caricamento dei messaggi…', 'Caricamento della conversazione…'],
    heading: 'generale',
  },
  { path: '/posta', link: /^In arrivo/u, shellHeading: 'In arrivo', skeletons: ['Caricamento della posta…'], heading: 'In arrivo' },
  {
    path: '/posta/da-leggere',
    link: /^In arrivo/u,
    shellHeading: 'In arrivo',
    skeletons: ['Caricamento della posta…'],
    heading: 'In arrivo',
  },
  {
    path: '/lavoro',
    link: 'Il mio lavoro',
    shellHeading: 'Il mio lavoro',
    skeletons: ['Caricamento dei task…'],
    heading: 'Il mio lavoro',
  },
  { path: '/progetti', link: 'Progetti', shellHeading: 'Progetti', skeletons: ['Caricamento dei task…'], heading: 'Progetti' },
  { path: '/persone/elisa', link: /^elisa/u, shellHeading: /^Task di/u, skeletons: ['Caricamento dei task…'], heading: /^Task di/u },
  {
    path: '/programmati',
    link: 'Programmati',
    shellHeading: 'Programmati',
    skeletons: ['Caricamento degli invii programmati…'],
    heading: 'Programmati',
  },
]

const spaceLoads = async (app, page) => {
  const path = await draft(page, 'Aurora', 'anna')
  const client = await accept(app, db, await send(app, page, 'Aurora', 'anna@example.test'), 'anna', 'Anna', path)
  await client.getByRole('link', { name: 'Scrivi tu', exact: true }).click()
  await client.getByRole('textbox', { name: 'Messaggio', exact: true }).fill('Controlli il titolo della guida?')
  await button(client, 'Invia in Aurora').click()
  await client.waitForURL(/\/conversazione\//u)
  const thread = new URL(client.url()).pathname
  const status = (name) => visible(page.getByRole('status', { name, exact: true })).first()
  const request = visible(page.getByText('Controlli il titolo della guida?')).first()

  const loads = [
    [path, 'Caricamento delle richieste…'],
    [thread, 'Caricamento della conversazione…'],
  ]
  await Array.fromAsync(loads, async ([url, skeleton]) => {
    await instant(page, async () => {
      await page.goto(url)
      await page.getByRole('banner').waitFor()
      await status(skeleton).waitFor()
    })
    await request.waitFor()
    await page.getByRole('navigation', { name: 'Spazio' }).waitFor()
    assert.equal(await status(skeleton).count(), 0, url)
    await checkLayout(page, `instant-load${url.replaceAll('/', '-')}`)
    await page.setViewportSize({ width: 1440, height: 940 })
  })
}

test('a hard load shows the sidebar frame and the region skeletons at once', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t, ['giulia', 'elisa'])
  const page = await app.signIn('giulia')
  const sidebar = page.getByRole('navigation', { name: 'Navigazione' })
  const status = (name) => visible(page.getByRole('status', { name, exact: true })).first()
  const heading = (name) => visible(page.getByRole('heading', { name, exact: true, level: 1 })).first()
  const link = (name) => visible(sidebar.getByRole('link', { name, exact: typeof name === 'string' }))
  const conversation = page.getByRole('region', { name: 'Conversazione' })
  await visible(page.getByRole('textbox', { name: 'Scrivi in #generale…' })).fill('Un filo da aprire')
  await visible(page.getByRole('button', { name: 'Invia', exact: true })).click()
  const message = visible(page.getByRole('article').filter({ hasText: 'Un filo da aprire' })).first()
  await message.waitFor()
  const thread = await message.getAttribute('data-message-id')
  assert.ok(thread)

  await Array.fromAsync(VIEWS(thread), async ({ path, link: current, shellHeading, skeletons, heading: title }) => {
    await instant(page, async () => {
      await page.goto(path)
      await sidebar.waitFor()
      await Promise.all([/^In arrivo/u, 'Il mio lavoro', 'Progetti', 'Programmati'].map((name) => link(name).waitFor()))
      await visible(sidebar.getByRole('button', { name: 'Nuovo canale', exact: true })).waitFor()
      await status('Caricamento dei canali…').waitFor()
      await status('Caricamento dell’account…').waitFor()
      await (shellHeading ? heading(shellHeading) : visible(page.getByRole('heading', { level: 1 })).first()).waitFor()
      await Promise.all(skeletons.map((skeleton) => status(skeleton).waitFor()))
    })
    await heading(title).waitFor()
    await link('generale').waitFor()
    assert.equal(await link(current).getAttribute('aria-current'), 'page', path)
    await visible(sidebar.getByRole('button', { name: 'Menu account' })).waitFor()
    assert.equal(await status('Caricamento dei canali…').count(), 0, path)
    await Promise.all(skeletons.map((skeleton) => status(skeleton).waitFor({ state: 'detached' })))
    if (path.includes('/conversazione/')) {
      await visible(conversation.getByText('Un filo da aprire')).waitFor()
    }
    await checkLayout(page, `instant-load${path.replaceAll('/', '-')}`)
    await page.setViewportSize({ width: 1440, height: 940 })
  })
  await spaceLoads(app, page)
  assert.deepEqual(app.errors, [])
})
