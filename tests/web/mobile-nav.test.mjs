import assert from 'node:assert/strict'
import { test } from 'node:test'

import { checkLayout, visible, workspace } from './helpers.mjs'

const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()

const coversItsBox = (panel) => {
  const { left, top, width, height } = panel.getBoundingClientRect()
  const steps = Array.from({ length: 19 }, (_, index) => (index + 1) / 20)
  return steps.every((x) => steps.every((y) => panel.contains(document.elementFromPoint(left + width * x, top + height * y))))
}

test('on a phone the sidebar is a drawer and a thread covers the list', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  const page = await app.signIn('giulia', { viewport: { width: 390, height: 844 }, hasTouch: true })
  const navigation = page.getByRole('navigation', { name: 'Navigation' })
  const heading = (name) => visible(page.getByRole('heading', { name, exact: true, level: 1 })).first()
  const feed = page.getByLabel('Messages in #general')

  assert.equal(await navigation.isVisible(), false)
  await button(page, 'Open navigation').click()
  await navigation.waitFor()
  await navigation.getByRole('link', { name: 'My work', exact: true }).click()
  await page.waitForURL((url) => url.pathname === '/spaces/internal/work')
  await navigation.waitFor({ state: 'hidden' })
  await heading('My work').waitFor()

  await button(page, 'Open navigation').click()
  await navigation.waitFor()
  await button(navigation, 'Close navigation').click()
  await navigation.waitFor({ state: 'hidden' })

  await button(page, 'Open navigation').click()
  await navigation.getByRole('link', { name: 'general', exact: true }).click()
  await page.waitForURL((url) => url.pathname === '/spaces/internal/c/general')
  await navigation.waitFor({ state: 'hidden' })
  await heading('general').waitFor()

  await button(page, 'Open navigation').click()
  await button(navigation, 'Search').click()
  const search = page.getByRole('dialog', { name: 'Search T-Board' }).getByPlaceholder('Search messages, channels, people…')
  await search.fill('My work')
  await search.press('Enter')
  await page.waitForURL((url) => url.pathname === '/spaces/internal/work')
  await heading('My work').waitFor()
  await navigation.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('#sidebar').evaluate((node) => node.matches(':popover-open')), false)
  await button(page, 'Open navigation').click()
  await navigation.getByRole('link', { name: 'general', exact: true }).click()
  await page.waitForURL((url) => url.pathname === '/spaces/internal/c/general')
  await heading('general').waitFor()

  await page.keyboard.press('ControlOrMeta+Shift+Enter')
  const composer = page.getByRole('dialog', { name: 'New task' })
  await composer.waitFor()
  await page.keyboard.press('Escape')
  await composer.waitFor({ state: 'hidden' })

  await visible(page.getByRole('textbox', { name: 'Write in #general…' })).fill('From the phone')
  await button(page, 'Send').click()
  const message = visible(page.getByRole('article').filter({ hasText: 'From the phone' })).first()
  await message.waitFor()
  const id = await message.getAttribute('data-message-id')
  assert.ok(id)
  assert.equal(await visible(message.getByRole('button', { name: 'Add reaction' })).count(), 0)
  await button(message, 'More actions').click()
  await page.getByRole('menu').getByRole('group', { name: 'Reactions' }).waitFor()
  await page.getByRole('menuitem', { name: 'Reply' }).click()
  await page.waitForURL((url) => url.pathname === `/spaces/internal/c/general/conversation/${id}`)
  const panel = visible(page.getByRole('region', { name: 'Conversation' }))
  await panel.waitFor()
  assert.deepEqual(await panel.boundingBox(), { x: 0, y: 0, width: 390, height: 844 })
  assert.equal(await panel.evaluate(coversItsBox), true, 'nothing of the list shows above the thread')

  await visible(page.getByRole('link', { name: 'Close conversation' })).click()
  await page.waitForURL((url) => url.pathname === '/spaces/internal/c/general')
  await panel.waitFor({ state: 'hidden' })
  await visible(feed).waitFor()
  await heading('general').waitFor()

  const screens = [
    ['/spaces/internal/c/general', 'general'],
    [`/spaces/internal/c/general/conversation/${id}`, 'general'],
    ['/spaces/internal/c/general/task', 'general'],
    ['/spaces/internal/inbox', 'Inbox'],
    ['/spaces/internal/work', 'My work'],
    ['/spaces/internal/projects', 'Projects'],
    ['/spaces/internal/scheduled', 'Scheduled'],
    ['/spaces/internal/people', 'People and agents'],
    ['/spaces/internal/people/giulia', /^Tasks of /u],
    ['/spaces/internal/access', 'Access'],
  ]
  await Array.fromAsync(screens, async ([path, title]) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(path)
    await visible(page.getByRole('heading', { name: title, level: 1 }))
      .first()
      .waitFor()
    await checkLayout(page, `mobile${path.replace(id, 'open').replaceAll('/', '-')}`)
  })
  assert.deepEqual(app.errors, [])
})
