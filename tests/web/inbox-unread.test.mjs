import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'

import { boardPrincipal, profileActor } from '../../lib/board/connection.ts'
import { toExactMentions } from '../../lib/board/mention-text.ts'
import { inboxPair, visible, workspace } from './helpers.mjs'

const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()

const MENTION = 'There is news for @giulia'

test('a thread stays unread when it is marked while open and is read when it opens again', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const { page, elisa } = await inboxPair(app)
  const main = visible(page.getByRole('main'))
  const row = main.getByRole('article').filter({ hasText: 'There is news for' })
  const markRead = row.getByRole('button', { name: 'Mark as read', exact: true })
  const markUnread = row.getByRole('button', { name: 'Mark as unread', exact: true })
  const panel = visible(page.getByRole('region', { name: 'Conversation' }))
  const folders = page.getByRole('navigation', { name: 'Filter inbox' })
  const inbox = visible(page.getByRole('navigation', { name: 'Navigation' }).getByRole('link', { name: /^Inbox/u })).first()
  const staysUnread = async (step) => {
    await page.clock.runFor(1000)
    await inbox.filter({ hasText: /1\s*unread/u }).waitFor()
    assert.equal(await markRead.count(), 1, `${step}: the thread was marked read again`)
  }
  const isRead = async () => {
    await inbox.filter({ hasNotText: /unread/u }).waitFor()
    await markUnread.and(page.locator(':enabled')).waitFor()
  }
  const open = async () => {
    await row.getByRole('link').click()
  }
  const loaded = async () => {
    await visible(panel.getByText('There is news for')).first().waitFor()
  }
  const close = async () => {
    await panel.getByRole('link', { name: /^Close/u }).click()
    await page.waitForURL((url) => url.pathname === '/spaces/internal/inbox')
  }

  await visible(elisa.getByRole('textbox', { name: 'Write in #general…' })).fill(MENTION)
  await button(elisa, 'Send').click()
  await inbox.filter({ hasText: /1\s*unread/u }).waitFor()
  await page.goto('/spaces/internal/inbox')
  await markRead.click()
  await isRead()

  await t.test('marked before the thread has loaded', async () => {
    await open()
    await markUnread.click()
    await loaded()
    await staysUnread('opening')
  })

  await t.test('switched to another folder', async () => {
    await visible(folders.getByRole('link', { name: /^Unread/u })).click()
    await page.waitForURL((url) => url.pathname.startsWith('/spaces/internal/inbox/unread/conversation/'))
    await loaded()
    await staysUnread('switching folder')
    await visible(folders.getByRole('link', { name: 'All', exact: true })).click()
    await page.waitForURL((url) => url.pathname.startsWith('/spaces/internal/inbox/conversation/'))
  })

  await t.test('opened again', async () => {
    await close()
    await open()
    await isRead()
    await close()
    await markUnread.click()
    await staysUnread('closed')
    await open()
    await isRead()
  })

  await t.test('opened from the page of all the spaces', async () => {
    await visible(elisa.getByRole('textbox', { name: 'Write in #general…' })).fill('Another update for @giulia')
    await button(elisa, 'Send').click()
    await inbox.filter({ hasText: /1\s*unread/u }).waitFor()
    await page.goto('/spaces')
    const unread = page.getByRole('region', { name: 'Unread' })
    await unread.getByRole('link', { name: /Another update for/u }).click()
    await page.waitForURL((url) => url.pathname.startsWith('/spaces/internal/inbox/conversation/'))
    await visible(panel.getByText('Another update for')).first().waitFor()
    await inbox.filter({ hasNotText: /unread/u }).waitFor()
    await page.goto('/spaces')
    await unread.waitFor({ state: 'detached' })
  })
  await t.test('the spaces overview expands and collapses unread messages after the first twenty', async () => {
    process.env.BOARD_URL = app.boardUrl
    const team = board({})
    const principal = await boardPrincipal(team)
    const author = team.as('elisa')
    const updates = Array.from({ length: 20 }, (_, index) => `Update ${index + 1} for`)
    await Promise.all(
      updates.map(async (message) => {
        const text = toExactMentions(`${message} @giulia`, (handle) => profileActor(principal, handle))
        return await author.post('general', { text, noSync: true })
      })
    )
    const last = 'Update 21 for'
    await visible(elisa.getByRole('textbox', { name: 'Write in #general…' })).fill(`${last} @giulia`)
    await button(elisa, 'Send').click()
    await Promise.all(
      [...updates, last].map(async (text) => {
        await visible(elisa.getByRole('article').filter({ hasText: text }))
          .first()
          .waitFor()
      })
    )
    await page.goto('/spaces')
    const unread = page.getByRole('region', { name: 'Unread' })
    const rows = unread.getByRole('listitem')
    await unread.getByText('Show one more').waitFor()
    assert.equal(await rows.count(), 20)
    await unread.getByText('Show one more').click()
    assert.equal(await rows.count(), 21)
    await unread.getByText('Show less').click()
    assert.equal(await rows.count(), 20)
  })
  assert.deepEqual(app.errors, [])
})
