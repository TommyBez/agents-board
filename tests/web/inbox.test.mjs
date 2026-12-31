import assert from 'node:assert/strict'
import { test } from 'node:test'

import { inboxPair, toast, visible, workspace } from './helpers.mjs'

const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()

const MENTION = 'There is news for @giulia'

test('the inbox counts mentions, marks a thread read once and keeps the thread across folders', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const { page, elisa } = await inboxPair(app)
  const sidebar = page.getByRole('navigation', { name: 'Navigation' })
  const inbox = visible(sidebar.getByRole('link', { name: /^Inbox/u })).first()
  const list = visible(page.getByRole('main'))
  const row = list.getByRole('article').filter({ hasText: 'There is news for' })
  const panel = page.getByRole('region', { name: 'Conversation' })
  const folders = page.getByRole('navigation', { name: 'Filter inbox' })
  const folder = (name) => visible(folders.getByRole('link', { name, exact: typeof name === 'string' }))
  const reads = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.headers()['next-action'] && /"action":"read"/u.test(request.postData() ?? '')) {
      reads.push(request.url())
    }
  })

  await visible(elisa.getByRole('textbox', { name: 'Write in #general…' })).fill(MENTION)
  await button(elisa, 'Send').click()
  const sent = visible(elisa.getByRole('article').filter({ hasText: 'There is news for' })).first()
  await sent.waitFor()
  const id = await sent.getAttribute('data-message-id')
  assert.ok(id)

  await inbox.filter({ hasText: /1\s*unread/u }).waitFor({ timeout: 30_000 })

  await inbox.click()
  await page.waitForURL((url) => url.pathname === '/spaces/internal/inbox')
  await folder(/^Unread.*1\s*unread/u).click()
  await page.waitForURL((url) => url.pathname === '/spaces/internal/inbox/unread')
  await row.getByRole('button', { name: 'Mark as read', exact: true }).waitFor()
  await row.getByRole('link').click()
  await page.waitForURL((url) => url.pathname === `/spaces/internal/inbox/unread/conversation/${id}`)
  await visible(panel.getByText('There is news for')).first().waitFor()
  await inbox.filter({ hasNotText: /unread/u }).waitFor()
  await row.waitFor({ state: 'detached' })
  await visible(panel.getByText('There is news for')).first().waitFor()
  await page.clock.runFor(2000)
  assert.equal(reads.length, 1, 'Opening an unread thread marks it read once')

  await folder('All').click()
  await page.waitForURL((url) => url.pathname === `/spaces/internal/inbox/conversation/${id}`)
  await visible(panel.getByText('There is news for')).first().waitFor()
  await row.getByRole('button', { name: 'Mark as unread', exact: true }).click()
  await row.getByRole('button', { name: 'Mark as read', exact: true }).waitFor()
  await inbox.filter({ hasText: /1\s*unread/u }).waitFor()
  await page.clock.runFor(2000)
  await page.goto('/spaces/internal/inbox')
  await row.getByRole('button', { name: 'Mark as read', exact: true }).waitFor()
  assert.equal(reads.length, 1, 'Marking the open thread unread sticks')
  await row.getByRole('button', { name: 'Mark as read', exact: true }).click()
  await row.getByRole('button', { name: 'Mark as unread', exact: true }).waitFor()

  await page.goto('/spaces/internal/inbox')
  await row.getByRole('button', { name: 'Snooze', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Tomorrow at 9' }).click()
  await toast(page, 'Conversation snoozed').waitFor()
  await row.waitFor({ state: 'detached' })
  await folder('Snoozed').click()
  await page.waitForURL((url) => url.pathname === '/spaces/internal/inbox/snoozed')
  await row.getByRole('button', { name: 'Move back to inbox', exact: true }).waitFor()
  await row.getByRole('button', { name: 'Mark as unread', exact: true }).click()
  await row.getByRole('button', { name: 'Mark as read', exact: true }).waitFor()
  await row.getByRole('button', { name: 'Remove from inbox', exact: true }).click()
  await toast(page, 'Removed from inbox').waitFor()
  await row.waitFor({ state: 'detached' })
  await page.reload()
  await folder('Snoozed').waitFor()
  assert.equal(await row.count(), 0)

  await page.goto(`/spaces/internal/inbox/conversation/${id}`)
  await visible(panel.getByText('There is news for')).first().waitFor()
  await folder(/^Unread/u).click()
  await page.waitForURL((url) => url.pathname === `/spaces/internal/inbox/unread/conversation/${id}`)
  await visible(panel.getByText('There is news for')).first().waitFor()
  await folder('Snoozed').click()
  await page.waitForURL((url) => url.pathname === `/spaces/internal/inbox/snoozed/conversation/${id}`)
  await visible(panel.getByText('There is news for')).first().waitFor()
  assert.equal(await folder('Snoozed').getAttribute('aria-current'), 'page')

  const FOLLOWED = 'Conversation notifications: followed'
  const OFF = 'Conversation notifications: off'
  const bell = (name) => visible(panel.getByRole('button', { name, exact: true }))
  await visible(panel.getByRole('button', { name: new RegExp(`^(?:${FOLLOWED}|${OFF})$`, 'u') })).waitFor()
  const first = (await bell(FOLLOWED).count()) ? FOLLOWED : OFF
  const second = first === FOLLOWED ? OFF : FOLLOWED
  await bell(first).click()
  await page.getByRole('menuitem', { name: first === FOLLOWED ? 'Stop following' : 'Follow conversation' }).click()
  await bell(second).waitFor()
  await page.reload()
  await bell(second).waitFor()
  await bell(second).click()
  await page.getByRole('menuitem', { name: second === FOLLOWED ? 'Stop following' : 'Follow conversation' }).click()
  await bell(first).waitFor()
  await page.goto('/spaces/internal/c/general')
  await button(page, 'Follow channel in inbox').click()
  await toast(page, 'Now following #general').waitFor()
  await page.goto(`/spaces/internal/inbox/conversation/${id}`)
  await visible(panel.getByRole('button', { name: /^Conversation notifications: (?:from channel|followed)/u })).click()
  await page.getByRole('menuitem', { name: 'Mute conversation' }).click()
  await toast(page, 'Conversation muted').waitFor()
  await page.reload()
  await bell('Conversation notifications: muted').waitFor()
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage blocked', 'SecurityError')
      },
    })
  })
  await page.reload()
  await visible(panel.getByRole('button', { name: /^Conversation notifications: from channel/u })).click()
  await page.getByRole('menuitem', { name: 'Mute conversation' }).click()
  await toast(page, 'Conversation muted').waitFor()
  await bell('Conversation notifications: muted').waitFor()
  assert.deepEqual(app.errors, [])
})
