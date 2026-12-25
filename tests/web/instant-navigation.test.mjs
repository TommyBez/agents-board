import assert from 'node:assert/strict'
import { test } from 'node:test'

import { instant } from '@next/playwright'

import { article, button, follow, heading, link, status, textbox } from '../../lib/testing/web/page.mjs'
import { draft } from '../../lib/testing/web/space-fixtures.mjs'
import { conversation, createChannel, production, SECTIONS, sidebar, workspace, write } from './helpers.mjs'

const MESSAGES = 'Caricamento dei messaggi…'
const CONVERSATION = 'Caricamento della conversazione…'
const CHANNEL = { path: '/c/lancio', name: 'lancio', skeletons: [MESSAGES] }

const SPACE_TABS = [
  { name: 'Persone e agenti', segment: '/persone', title: 'Chi può leggere', skeletons: ['Caricamento di persone e agenti…'] },
  { name: 'Accessi', segment: '/accessi', skeletons: ['Caricamento degli accessi…'] },
  { name: 'Richieste', segment: '', skeletons: ['Caricamento delle richieste…'] },
]

const opensAtOnce = async (target, { path, title, skeletons, frame = sidebar(target.page()) }) => {
  const page = target.page()
  await instant(page, async () => {
    await follow(target, path)
    await frame.waitFor()
    assert.equal(await target.getAttribute('aria-current'), 'page', path)
    if (title) {
      await heading(page, title).waitFor()
    }
    await Promise.all(skeletons.map((skeleton) => status(page, skeleton).waitFor()))
  })
  await Promise.all(skeletons.map((skeleton) => status(page, skeleton).waitFor({ state: 'detached' })))
}

test('every link keeps the shared frame and shows the target skeletons at once', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const page = await app.signIn('giulia')
  const navigation = sidebar(page)
  const home = async () => {
    await page.goto('/c/generale')
    await heading(page, 'generale').waitFor()
    await textbox(page, 'Scrivi in #generale…').waitFor()
  }

  await createChannel(page, CHANNEL.name)
  await heading(page, CHANNEL.name).waitFor()
  await Array.fromAsync([CHANNEL, ...SECTIONS], async ({ name, ...section }) => {
    await home()
    await opensAtOnce(link(navigation, name ?? section.title), section)
    await heading(page, section.title ?? name).waitFor()
  })

  if (production) {
    await home()
    const prefetched = page.waitForResponse((response) => new URL(response.url()).pathname === CHANNEL.path)
    await link(navigation, CHANNEL.name).hover()
    await prefetched
    await page.waitForTimeout(500)
    await opensAtOnce(link(navigation, CHANNEL.name), { ...CHANNEL, title: CHANNEL.name })
  }

  await home()
  const tasks = { path: '/c/generale/task', title: 'generale', skeletons: ['Caricamento dei task…'] }
  await opensAtOnce(link(page, 'Task'), tasks)
  await page.getByRole('searchbox', { name: 'Filtra task' }).waitFor()

  await home()
  const message = await write(page, 'Un filo da seguire')
  const id = await message.getAttribute('data-message-id')
  const opened = conversation(page).getByText('Un filo da seguire')
  await message.hover()
  await instant(page, async () => {
    await follow(button(message, 'Rispondi'), `/c/generale/conversazione/${id}`)
    await article(page.getByLabel('Messaggi in #generale'), 'Un filo da seguire').waitFor()
    await status(page, CONVERSATION).waitFor()
  })
  await opened.waitFor()

  await page.goto(`/posta/conversazione/${id}`)
  await opened.waitFor()
  const unread = link(page.getByRole('navigation', { name: 'Filtra posta' }), 'Da leggere')
  const skeletons = ['Caricamento della posta…', CONVERSATION]
  await opensAtOnce(unread, { path: `/posta/da-leggere/conversazione/${id}`, title: 'In arrivo', skeletons })
  await opened.waitFor()
  assert.equal(await unread.getAttribute('aria-current'), 'page')

  const space = await draft(page, 'Aurora', 'anna')
  await page.goto(space)
  await status(page, 'Caricamento delle richieste…').waitFor({ state: 'detached' })
  const frame = page.getByRole('navigation', { name: 'Spazio' })
  await Array.fromAsync(SPACE_TABS, async ({ name, segment, ...tab }) => {
    await opensAtOnce(link(frame, name), { ...tab, path: space + segment, frame })
  })
})
