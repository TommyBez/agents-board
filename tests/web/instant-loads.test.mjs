import assert from 'node:assert/strict'
import { test } from 'node:test'

import { instant } from '@next/playwright'

import { accept, draft, send } from '../../lib/testing/web/space-fixtures.mjs'
import { checkLayout, db, parallelViews, visible, workspace } from './helpers.mjs'

const viewsOf = (space, person, thread) => [
  { path: `${space}/c/generale`, link: 'generale', skeletons: ['Caricamento dei messaggi…'], heading: 'generale' },
  { path: `${space}/c/generale/task`, link: 'generale', skeletons: ['Caricamento dei task…'], heading: 'generale' },
  {
    path: `${space}/c/generale/conversazione/${thread}`,
    link: 'generale',
    skeletons: ['Caricamento dei messaggi…', 'Caricamento della conversazione…'],
    heading: 'generale',
  },
  {
    path: `${space}/posta`,
    link: /^Posta/u,
    shellHeading: 'Posta',
    skeletons: ['Caricamento della posta…'],
    heading: 'Posta',
  },
  {
    path: `${space}/posta/da-leggere`,
    link: /^Posta/u,
    shellHeading: 'Posta',
    skeletons: ['Caricamento della posta…'],
    heading: 'Posta',
  },
  {
    path: `${space}/lavoro`,
    link: 'Il mio lavoro',
    shellHeading: 'Il mio lavoro',
    skeletons: ['Caricamento dei task…'],
    heading: 'Il mio lavoro',
  },
  {
    path: `${space}/progetti`,
    link: 'Progetti',
    shellHeading: 'Progetti',
    skeletons: ['Caricamento dei task…'],
    heading: 'Progetti',
  },
  {
    path: `${space}/persone/${person}`,
    link: new RegExp(`^${person}`, 'iu'),
    shellHeading: /^Task di/u,
    skeletons: ['Caricamento dei task…'],
    heading: /^Task di/u,
  },
  {
    path: `${space}/programmati`,
    link: 'Programmati',
    shellHeading: 'Programmati',
    skeletons: ['Caricamento degli invii programmati…'],
    heading: 'Programmati',
  },
  {
    path: `${space}/persone`,
    link: 'Persone e agenti',
    shellHeading: 'Persone e agenti',
    skeletons: ['Caricamento di persone e agenti…'],
    heading: 'Persone e agenti',
  },
  {
    path: `${space}/accessi`,
    link: 'Accessi',
    shellHeading: 'Accessi',
    skeletons: ['Caricamento degli accessi…'],
    heading: 'Accessi',
  },
]

const FRAME = [/^Posta/u, 'Il mio lavoro', 'Progetti', 'Programmati', 'Persone e agenti']

const post = async (page, text) => {
  await visible(page.getByRole('textbox', { name: 'Scrivi in #generale…' })).fill(text)
  await visible(page.getByRole('button', { name: 'Invia', exact: true })).click()
  const message = visible(page.getByRole('article').filter({ hasText: text })).first()
  await message.waitFor()
  const thread = await message.getAttribute('data-message-id')
  assert.ok(thread)
  return thread
}

const loads = async (app, session, routes, { prerendered }) => {
  await parallelViews(app, session, routes, async (page, views) => {
    const sidebar = page.getByRole('navigation', { name: 'Navigazione' })
    const status = (name) => visible(page.getByRole('status', { name, exact: true })).first()
    const heading = (name) => visible(page.getByRole('heading', { name, exact: true, level: 1 })).first()
    const link = (name) => visible(sidebar.getByRole('link', { name, exact: typeof name === 'string' }))
    const newChannel = visible(sidebar.getByRole('button', { name: 'Nuovo canale', exact: true }))
    const conversation = page.getByRole('region', { name: 'Conversazione' })

    await Array.fromAsync(views, async ({ path, link: current, shellHeading, skeletons, heading: title }) => {
      await instant(
        page,
        async () => {
          await page.goto(path)
          await sidebar.waitFor()
          if (prerendered) {
            await Promise.all(FRAME.map((name) => link(name).waitFor()))
            await newChannel.waitFor()
          }
          await status('Caricamento dei canali…').waitFor()
          await status('Caricamento dell’account…').waitFor()
          await (shellHeading ? heading(shellHeading) : visible(page.getByRole('heading', { level: 1 })).first()).waitFor()
          await Promise.all(skeletons.map((skeleton) => status(skeleton).waitFor()))
        },
        { baseURL: app.origin }
      )
      await heading(title).waitFor()
      await link('generale').waitFor()
      await Promise.all(FRAME.map((name) => link(name).waitFor()))
      await newChannel.waitFor()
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
  })
}

test('a hard load shows the sidebar frame and the region skeletons at once', { timeout: 300_000 }, async (t) => {
  const app = await workspace(t, ['giulia', 'elisa'])
  const page = await app.openInterno('giulia')
  await loads(app, page, viewsOf('/spazi/interno', 'elisa', await post(page, 'Un filo da aprire')), { prerendered: true })

  await t.test('in the space of a client, whose links are not known at build time', async () => {
    const aurora = await draft(page, 'Aurora')
    await accept(app, db, await send(app, page, 'Aurora', 'anna@example.test'), 'anna', 'Anna', aurora)
    await page.goto(`${aurora}/c/generale`)
    await loads(app, page, viewsOf(aurora, 'anna', await post(page, 'Un filo da aprire')), { prerendered: false })
  })
  assert.deepEqual(app.errors, [])
})
