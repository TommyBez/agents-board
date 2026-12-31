import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import { instant } from '@next/playwright'

import { draft } from '../../lib/testing/web/space-fixtures.mjs'
import { parallelViews, production, visible, workspace } from './helpers.mjs'

const CHANNEL = 'launch'

const linksOf = (space, person) => [
  { name: CHANNEL, path: `${space}/c/${CHANNEL}`, skeleton: 'Loading messages…' },
  { name: /^Inbox/u, path: `${space}/inbox`, heading: 'Inbox', skeleton: 'Loading inbox…' },
  { name: 'My work', path: `${space}/work`, heading: 'My work', skeleton: 'Loading tasks…' },
  { name: 'Projects', path: `${space}/projects`, heading: 'Projects', skeleton: 'Loading tasks…' },
  { name: 'Scheduled', path: `${space}/scheduled`, heading: 'Scheduled', skeleton: 'Loading scheduled messages…' },
  { name: 'People and agents', path: `${space}/people`, heading: 'People and agents', skeleton: 'Loading people and agents…' },
  { name: 'Access', path: `${space}/access`, heading: 'Access', skeleton: 'Loading access…' },
  {
    name: new RegExp(`^${person}`, 'u'),
    path: `${space}/people/${person}`,
    heading: /^Tasks of/u,
    skeleton: 'Loading tasks…',
  },
]

const controls = (page) => {
  const sidebar = page.getByRole('navigation', { name: 'Navigation' })
  const link = (name) => visible(sidebar.getByRole('link', { name, exact: typeof name === 'string' })).first()
  const status = (name) => visible(page.getByRole('status', { name, exact: true })).first()
  const heading = (name) => visible(page.getByRole('heading', { name, exact: typeof name === 'string', level: 1 })).first()
  const panel = page.getByRole('region', { name: 'Conversation' })
  const home = async (space = '/spaces/internal', back = false) => {
    const path = `${space}/c/general`
    if (back) {
      await page.goBack()
      await page.waitForURL((url) => url.pathname === path)
    } else {
      await page.goto(path)
    }
    await heading('general').waitFor()
    await visible(page.getByRole('textbox', { name: 'Write in #general…' })).waitFor()
  }
  const openChannel = async (space) => {
    await visible(sidebar.getByRole('button', { name: 'New channel', exact: true })).click()
    await page.getByRole('dialog').getByLabel('Channel name').fill(CHANNEL)
    await page.getByRole('dialog').getByRole('button', { name: 'Create channel', exact: true }).click()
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
      page.waitForResponse((response) => new URL(response.url()).pathname === `/spaces/internal/c/${CHANNEL}`),
      link(CHANNEL).hover(),
    ])
    await prefetched.finished()
    await instant(page, async () => {
      await link(CHANNEL).click()
      await navigate(page, `/spaces/internal/c/${CHANNEL}`)
      await heading(CHANNEL).waitFor()
      await status('Loading messages…').waitFor()
    })
  }

  await home()
  await instant(page, async () => {
    await visible(page.getByRole('link', { name: /^Task/u }))
      .first()
      .click()
    await navigate(page, '/spaces/internal/c/general/task')
    await heading('general').waitFor()
    assert.equal(
      await visible(page.getByRole('link', { name: /^Task/u }))
        .first()
        .getAttribute('aria-current'),
      'page'
    )
    await status('Loading tasks…').waitFor()
  })
  await visible(page.getByRole('searchbox', { name: 'Filter tasks' })).waitFor()
}

test('every link keeps the shared frame and shows the target skeletons at once', { timeout: 300_000 }, async (t) => {
  const app = await workspace(t)
  const page = await app.openInternal('giulia')
  const { home, openChannel, status, heading, panel } = controls(page)
  await openChannel('/spaces/internal')
  const aurora = await draft(page, 'Aurora')
  await home(aurora)
  await openChannel(aurora)

  await Promise.all([
    parallelViews(app, page, linksOf('/spaces/internal', 'elisa'), follow('/spaces/internal')),
    t.test('in the space of a client', async () => {
      await parallelViews(app, page, linksOf(aurora, 'giulia'), follow(aurora))
    }),
    channelNavigation(page),
  ])

  await home()
  await visible(page.getByRole('textbox', { name: 'Write in #general…' })).fill('A thread to follow')
  await visible(page.getByRole('button', { name: 'Send', exact: true })).click()
  const message = visible(page.getByRole('article').filter({ hasText: 'A thread to follow' })).first()
  await message.waitFor()
  const id = await message.getAttribute('data-message-id')
  assert.ok(id)
  await message.hover()
  await instant(page, async () => {
    await visible(message.getByRole('button', { name: 'Reply', exact: true })).click()
    await navigate(page, `/spaces/internal/c/general/conversation/${id}`)
    await visible(page.getByLabel('Messages in #general')).waitFor()
    await message.waitFor()
    await status('Loading conversation…').waitFor()
  })
  await visible(panel.getByText('A thread to follow')).first().waitFor()
  await page.goto(`/spaces/internal/inbox/conversation/${id}`)
  await visible(panel.getByText('A thread to follow')).first().waitFor()
  const folders = page.getByRole('navigation', { name: 'Filter inbox' })
  await instant(page, async () => {
    await visible(folders.getByRole('link', { name: /^Unread/u })).click()
    await navigate(page, `/spaces/internal/inbox/unread/conversation/${id}`)
    await heading('Inbox').waitFor()
    await status('Loading inbox…').waitFor()
    await status('Loading conversation…').waitFor()
  })
  await visible(panel.getByText('A thread to follow')).first().waitFor()
  assert.equal(await visible(folders.getByRole('link', { name: /^Unread/u })).getAttribute('aria-current'), 'page')

  assert.deepEqual(app.errors, [])
})
