import assert from 'node:assert/strict'
import { test } from 'node:test'

import { instant } from '@next/playwright'

import { draft } from '../../lib/testing/web/space-fixtures.mjs'
import { production, visible, workspace } from './helpers.mjs'

const CHANNEL = 'lancio'

const LINKS = [
  { name: CHANNEL, path: `/c/${CHANNEL}`, skeleton: 'Caricamento dei messaggi…' },
  { name: /^In arrivo/u, path: '/posta', heading: 'In arrivo', skeleton: 'Caricamento della posta…' },
  { name: 'Il mio lavoro', path: '/lavoro', heading: 'Il mio lavoro', skeleton: 'Caricamento dei task…' },
  { name: 'Progetti', path: '/progetti', heading: 'Progetti', skeleton: 'Caricamento dei task…' },
  { name: 'Programmati', path: '/programmati', heading: 'Programmati', skeleton: 'Caricamento degli invii programmati…' },
  { name: /^elisa/u, path: '/persone/elisa', heading: /^Task di/u, skeleton: 'Caricamento dei task…' },
]

const spaceTabs = async (page) => {
  const path = await draft(page, 'Aurora', 'anna')
  const tabs = page.getByRole('navigation', { name: 'Spazio' })
  const tab = (name) => tabs.getByRole('link', { name, exact: true })
  const status = (name) => visible(page.getByRole('status', { name, exact: true })).first()
  await page.goto(path)
  await status('Caricamento delle richieste…').waitFor({ state: 'detached' })

  await Array.fromAsync(SPACE_TABS, async ({ name, segment, heading, skeleton }) => {
    await instant(page, async () => {
      await tab(name).click()
      await page.waitForURL((url) => url.pathname === path + segment)
      await tabs.waitFor()
      assert.equal(await tab(name).getAttribute('aria-current'), 'page', name)
      if (heading) {
        await page.getByRole('heading', { name: heading, exact: true, level: 1 }).waitFor()
      }
      await status(skeleton).waitFor()
    })
    await status(skeleton).waitFor({ state: 'detached' })
  })
}

test('every link keeps the shared frame and shows the target skeletons at once', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const page = await app.signIn('giulia')
  const sidebar = page.getByRole('navigation', { name: 'Navigazione' })
  const link = (name) => visible(sidebar.getByRole('link', { name, exact: typeof name === 'string' })).first()
  const status = (name) => visible(page.getByRole('status', { name, exact: true })).first()
  const heading = (name) => visible(page.getByRole('heading', { name, exact: typeof name === 'string', level: 1 })).first()
  const panel = page.getByRole('region', { name: 'Conversazione' })
  const home = async () => {
    await page.goto('/c/generale')
    await heading('generale').waitFor()
    await visible(page.getByRole('textbox', { name: 'Scrivi in #generale…' })).waitFor()
  }

  await page.getByRole('button', { name: 'Nuovo canale', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Nome del canale').fill(CHANNEL)
  await page.getByRole('dialog').getByRole('button', { name: 'Crea canale', exact: true }).click()
  await page.waitForURL((url) => url.pathname === `/c/${CHANNEL}`)
  await heading(CHANNEL).waitFor()

  await Array.fromAsync(LINKS, async ({ name, path, heading: title, skeleton }) => {
    await home()
    await instant(page, async () => {
      await link(name).click()
      await page.waitForURL((url) => url.pathname === path)
      await sidebar.waitFor()
      assert.equal(await link(name).getAttribute('aria-current'), 'page', path)
      if (title) {
        await heading(title).waitFor()
      }
      await status(skeleton).waitFor()
    })
    await heading(title ?? CHANNEL).waitFor()
    await status(skeleton).waitFor({ state: 'detached' })
  })

  if (production) {
    await home()
    const prefetched = page.waitForResponse((response) => new URL(response.url()).pathname === `/c/${CHANNEL}`)
    await link(CHANNEL).hover()
    await prefetched
    await page.waitForTimeout(500)
    await instant(page, async () => {
      await link(CHANNEL).click()
      await page.waitForURL((url) => url.pathname === `/c/${CHANNEL}`)
      await heading(CHANNEL).waitFor()
      await status('Caricamento dei messaggi…').waitFor()
    })
  }

  await home()
  await instant(page, async () => {
    await visible(page.getByRole('link', { name: /^Task/u }))
      .first()
      .click()
    await page.waitForURL((url) => url.pathname === '/c/generale/task')
    await heading('generale').waitFor()
    assert.equal(
      await visible(page.getByRole('link', { name: /^Task/u }))
        .first()
        .getAttribute('aria-current'),
      'page'
    )
    await status('Caricamento dei task…').waitFor()
  })
  await visible(page.getByRole('searchbox', { name: 'Filtra task' })).waitFor()

  await home()
  await visible(page.getByRole('textbox', { name: 'Scrivi in #generale…' })).fill('Un filo da seguire')
  await visible(page.getByRole('button', { name: 'Invia', exact: true })).click()
  const message = visible(page.getByRole('article').filter({ hasText: 'Un filo da seguire' })).first()
  await message.waitFor()
  const id = await message.getAttribute('data-message-id')
  assert.ok(id)
  await message.hover()
  await instant(page, async () => {
    await visible(message.getByRole('button', { name: 'Rispondi', exact: true })).click()
    await page.waitForURL((url) => url.pathname === `/c/generale/conversazione/${id}`)
    await visible(page.getByLabel('Messaggi in #generale')).waitFor()
    await message.waitFor()
    await status('Caricamento della conversazione…').waitFor()
  })
  await visible(panel.getByText('Un filo da seguire')).first().waitFor()
  await page.goto(`/posta/conversazione/${id}`)
  await visible(panel.getByText('Un filo da seguire')).first().waitFor()
  const folders = page.getByRole('navigation', { name: 'Filtra posta' })
  await instant(page, async () => {
    await visible(folders.getByRole('link', { name: 'Da leggere', exact: true })).click()
    await page.waitForURL((url) => url.pathname === `/posta/da-leggere/conversazione/${id}`)
    await heading('In arrivo').waitFor()
    await status('Caricamento della posta…').waitFor()
    await status('Caricamento della conversazione…').waitFor()
  })
  await visible(panel.getByText('Un filo da seguire')).first().waitFor()
  assert.equal(await visible(folders.getByRole('link', { name: 'Da leggere', exact: true })).getAttribute('aria-current'), 'page')
  await spaceTabs(page)
  assert.deepEqual(app.errors, [])
})

const SPACE_TABS = [
  { name: 'Persone e agenti', segment: '/persone', heading: 'Chi può leggere', skeleton: 'Caricamento di persone e agenti…' },
  { name: 'Accessi', segment: '/accessi', skeleton: 'Caricamento degli accessi…' },
  { name: 'Richieste', segment: '', skeleton: 'Caricamento delle richieste…' },
]
