import assert from 'node:assert/strict'
import { test } from 'node:test'

import { instant } from '@next/playwright'

import { draft, seedClient } from '../../lib/testing/web/space-fixtures.mjs'
import { checkLayout, db, parallelViews, visible, workspace } from './helpers.mjs'

const viewsOf = (space, person, thread) => [
  { path: `${space}/c/general`, link: 'general', skeletons: ['Loading messages…'], heading: 'general' },
  { path: `${space}/c/general/task`, link: 'general', skeletons: ['Loading tasks…'], heading: 'general' },
  {
    path: `${space}/c/general/conversation/${thread}`,
    link: 'general',
    skeletons: ['Loading messages…', 'Loading conversation…'],
    heading: 'general',
  },
  {
    path: `${space}/inbox`,
    link: /^Inbox/u,
    shellHeading: 'Inbox',
    skeletons: ['Loading inbox…'],
    heading: 'Inbox',
  },
  {
    path: `${space}/inbox/unread`,
    link: /^Inbox/u,
    shellHeading: 'Inbox',
    skeletons: ['Loading inbox…'],
    heading: 'Inbox',
  },
  {
    path: `${space}/work`,
    link: 'My work',
    shellHeading: 'My work',
    skeletons: ['Loading tasks…'],
    heading: 'My work',
  },
  {
    path: `${space}/projects`,
    link: 'Projects',
    shellHeading: 'Projects',
    skeletons: ['Loading tasks…'],
    heading: 'Projects',
  },
  {
    path: `${space}/people/${person}`,
    link: new RegExp(`^${person}`, 'iu'),
    shellHeading: /^Tasks of/u,
    skeletons: ['Loading tasks…'],
    heading: /^Tasks of/u,
  },
  {
    path: `${space}/scheduled`,
    link: 'Scheduled',
    shellHeading: 'Scheduled',
    skeletons: ['Loading scheduled messages…'],
    heading: 'Scheduled',
  },
  {
    path: `${space}/people`,
    link: 'People and agents',
    shellHeading: 'People and agents',
    skeletons: ['Loading people and agents…'],
    heading: 'People and agents',
  },
  {
    path: `${space}/access`,
    link: 'Access',
    shellHeading: 'Access',
    skeletons: ['Loading access…'],
    heading: 'Access',
  },
]

const FRAME = [/^Inbox/u, 'My work', 'Projects', 'Scheduled', 'People and agents']

const post = async (page, text) => {
  await visible(page.getByRole('textbox', { name: 'Write in #general…' })).fill(text)
  await visible(page.getByRole('button', { name: 'Send', exact: true })).click()
  const message = visible(page.getByRole('article').filter({ hasText: text })).first()
  await message.waitFor()
  const thread = await message.getAttribute('data-message-id')
  assert.ok(thread)
  return thread
}

const loads = async (app, session, routes, { prerendered }) => {
  await parallelViews(app, session, routes, async (page, views) => {
    const sidebar = page.getByRole('navigation', { name: 'Navigation' })
    const status = (name) => visible(page.getByRole('status', { name, exact: true })).first()
    const heading = (name) => visible(page.getByRole('heading', { name, exact: true, level: 1 })).first()
    const link = (name) => visible(sidebar.getByRole('link', { name, exact: typeof name === 'string' }))
    const newChannel = visible(sidebar.getByRole('button', { name: 'New channel', exact: true }))
    const conversation = page.getByRole('region', { name: 'Conversation' })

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
          await status('Loading channels…').waitFor()
          await status('Loading account…').waitFor()
          await (shellHeading ? heading(shellHeading) : visible(page.getByRole('heading', { level: 1 })).first()).waitFor()
          await Promise.all(skeletons.map((skeleton) => status(skeleton).waitFor()))
        },
        { baseURL: app.origin }
      )
      await heading(title).waitFor()
      await link('general').waitFor()
      await Promise.all(FRAME.map((name) => link(name).waitFor()))
      await newChannel.waitFor()
      assert.equal(await link(current).getAttribute('aria-current'), 'page', path)
      await visible(sidebar.getByRole('button', { name: 'Account menu' })).waitFor()
      assert.equal(await status('Loading channels…').count(), 0, path)
      await Promise.all(skeletons.map((skeleton) => status(skeleton).waitFor({ state: 'detached' })))
      if (path.includes('/conversation/')) {
        await visible(conversation.getByText('A thread to open')).waitFor()
      }
      await checkLayout(page, `instant-load${path.replaceAll('/', '-')}`)
      await page.setViewportSize({ width: 1440, height: 940 })
    })
  })
}

test('a hard load shows the sidebar frame and the region skeletons at once', { timeout: 300_000 }, async (t) => {
  const app = await workspace(t, ['giulia', 'elisa'])
  const page = await app.openInternal('giulia')
  await loads(app, page, viewsOf('/spaces/internal', 'elisa', await post(page, 'A thread to open')), { prerendered: true })

  await t.test('in the space of a client, whose links are not known at build time', async () => {
    const aurora = await draft(page, 'Aurora')
    await seedClient(app, db, aurora, 'anna', 'Anna')
    await page.goto(`${aurora}/c/general`)
    await loads(app, page, viewsOf(aurora, 'anna', await post(page, 'A thread to open')), { prerendered: false })
  })
  assert.deepEqual(app.errors, [])
})
