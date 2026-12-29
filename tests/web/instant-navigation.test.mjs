import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import { instant } from '@next/playwright'

import { draft } from '../../lib/testing/web/space-fixtures.mjs'
import { parallelViews, production, visible, workspace } from './helpers.mjs'

const CHANNEL = 'lancio'

const linksOf = (space, person) => [
  { name: CHANNEL, path: `${space}/c/${CHANNEL}`, skeleton: 'Caricamento dei messaggi…' },
  { name: /^Posta/u, path: `${space}/posta`, heading: 'Posta', skeleton: 'Caricamento della posta…' },
  { name: 'Il mio lavoro', path: `${space}/lavoro`, heading: 'Il mio lavoro', skeleton: 'Caricamento dei task…' },
  { name: 'Progetti', path: `${space}/progetti`, heading: 'Progetti', skeleton: 'Caricamento dei task…' },
  { name: 'Programmati', path: `${space}/programmati`, heading: 'Programmati', skeleton: 'Caricamento degli invii programmati…' },
  { name: 'Persone e agenti', path: `${space}/persone`, heading: 'Persone e agenti', skeleton: 'Caricamento di persone e agenti…' },
  { name: 'Accessi', path: `${space}/accessi`, heading: 'Accessi', skeleton: 'Caricamento degli accessi…' },
  {
    name: new RegExp(`^${person}`, 'u'),
    path: `${space}/persone/${person}`,
    heading: /^Task di/u,
    skeleton: 'Caricamento dei task…',
  },
]

const controls = (page) => {
  const sidebar = page.getByRole('navigation', { name: 'Navigazione' })
  const link = (name) => visible(sidebar.getByRole('link', { name, exact: typeof name === 'string' })).first()
  const status = (name) => visible(page.getByRole('status', { name, exact: true })).first()
  const heading = (name) => visible(page.getByRole('heading', { name, exact: typeof name === 'string', level: 1 })).first()
  const panel = page.getByRole('region', { name: 'Conversazione' })
  const home = async (space = '/spazi/interno', back = false) => {
    const path = `${space}/c/generale`
    if (back) {
      await page.goBack()
      await page.waitForURL((url) => url.pathname === path)
    } else {
      await page.goto(path)
    }
    await heading('generale').waitFor()
    await visible(page.getByRole('textbox', { name: 'Scrivi in #generale…' })).waitFor()
  }
  const openChannel = async (space) => {
    await visible(sidebar.getByRole('button', { name: 'Nuovo canale', exact: true })).click()
    await page.getByRole('dialog').getByLabel('Nome del canale').fill(CHANNEL)
    await page.getByRole('dialog').getByRole('button', { name: 'Crea canale', exact: true }).click()
    await page.waitForURL((url) => url.pathname === `${space}/c/${CHANNEL}`)
    await heading(CHANNEL).waitFor()
  }
  return { sidebar, link, status, heading, panel, home, openChannel }
}

const navigate = async (page, path) => {
  const arrived = page.waitForURL((url) => url.pathname === path).then(() => true)
  const advancePrefetchRetries = async (remaining) => {
    if (remaining > 0 && !(await Promise.race([arrived, delay(75, false)]))) {
      await page.clock.fastForward(2000)
      await advancePrefetchRetries(remaining - 1)
    }
  }
  await advancePrefetchRetries(12)
  await arrived
}

const follow = (space) => async (page, links) => {
  const { sidebar, link, status, heading, home } = controls(page)
  await page.clock.install()
  await Array.fromAsync(links, async ({ name, path, heading: title, skeleton }, index) => {
    await home(space, index > 0)
    await instant(page, async () => {
      await link(name).click()
      await navigate(page, path)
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
}

const channelNavigation = async (page) => {
  const { link, status, heading, home } = controls(page)
  await page.clock.install()
  if (production) {
    await home()
    const [prefetched] = await Promise.all([
      page.waitForResponse((response) => new URL(response.url()).pathname === `/spazi/interno/c/${CHANNEL}`),
      link(CHANNEL).hover(),
    ])
    await prefetched.finished()
    await instant(page, async () => {
      await link(CHANNEL).click()
      await navigate(page, `/spazi/interno/c/${CHANNEL}`)
      await heading(CHANNEL).waitFor()
      await status('Caricamento dei messaggi…').waitFor()
    })
  }

  await home()
  await instant(page, async () => {
    await visible(page.getByRole('link', { name: /^Task/u }))
      .first()
      .click()
    await navigate(page, '/spazi/interno/c/generale/task')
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
}

test('every link keeps the shared frame and shows the target skeletons at once', { timeout: 300_000 }, async (t) => {
  const app = await workspace(t)
  const page = await app.openInterno('giulia')
  const { home, openChannel, status, heading, panel } = controls(page)
  await openChannel('/spazi/interno')
  const aurora = await draft(page, 'Aurora')
  await home(aurora)
  await openChannel(aurora)

  await Promise.all([
    parallelViews(app, page, linksOf('/spazi/interno', 'elisa'), follow('/spazi/interno')),
    t.test('in the space of a client', async () => {
      await parallelViews(app, page, linksOf(aurora, 'giulia'), follow(aurora))
    }),
    channelNavigation(page),
  ])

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
    await navigate(page, `/spazi/interno/c/generale/conversazione/${id}`)
    await visible(page.getByLabel('Messaggi in #generale')).waitFor()
    await message.waitFor()
    await status('Caricamento della conversazione…').waitFor()
  })
  await visible(panel.getByText('Un filo da seguire')).first().waitFor()
  await page.goto(`/spazi/interno/posta/conversazione/${id}`)
  await visible(panel.getByText('Un filo da seguire')).first().waitFor()
  const folders = page.getByRole('navigation', { name: 'Filtra posta' })
  await instant(page, async () => {
    await visible(folders.getByRole('link', { name: /^Da leggere/u })).click()
    await navigate(page, `/spazi/interno/posta/da-leggere/conversazione/${id}`)
    await heading('Posta').waitFor()
    await status('Caricamento della posta…').waitFor()
    await status('Caricamento della conversazione…').waitFor()
  })
  await visible(panel.getByText('Un filo da seguire')).first().waitFor()
  assert.equal(await visible(folders.getByRole('link', { name: /^Da leggere/u })).getAttribute('aria-current'), 'page')

  assert.deepEqual(app.errors, [])
})
