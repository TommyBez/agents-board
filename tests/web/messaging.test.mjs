import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import { board } from '@vercel/board'

import { article, button, described, threadUrl, toast, visible, workspace } from './helpers.mjs'

const until = async (check, message) => {
  const deadline = Date.now() + 10_000
  const checkAgain = async () => {
    if (await check()) {
      return
    }
    assert.ok(Date.now() < deadline, message)
    await delay(100)
    await checkAgain()
  }
  await checkAgain()
}

const watchFor = async (page, selector) => {
  await page.evaluate((watched) => {
    window.seen ??= {}
    const { seen } = window
    seen[watched] = Boolean(document.querySelector(watched))
    new MutationObserver(() => {
      if (document.querySelector(watched)) {
        seen[watched] = true
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true })
  }, selector)
  return () => page.evaluate((watched) => window.seen[watched], selector)
}

test('a member writes, edits, reacts, replies and pages back', { timeout: 300_000 }, async (t) => {
  const app = await workspace(t)
  const page = await app.openInternal('giulia')
  const feed = page.getByLabel('Messages in #general')
  const composer = () => visible(page.getByRole('textbox', { name: 'Write in #general…' }))
  const panel = page.getByRole('region', { name: 'Conversation' })
  const send = async (text) => {
    await composer().fill(text)
    await button(page.getByRole('main'), 'Send').click()
    await article(feed, text).waitFor()
  }

  const answer = Promise.withResolvers()
  const holdAction = async (route) => {
    if (route.request().method() === 'POST') {
      await answer.promise
    }
    await route.continue()
  }
  await page.route('**/c/general', holdAction)
  const sending = send('Plan the release')
  await visible(page.locator('[aria-busy="true"]', { hasText: 'Plan the release' })).waitFor()
  answer.resolve()
  await sending
  await page.unroute('**/c/general', holdAction)
  assert.equal(await visible(page.locator('[aria-busy="true"]')).count(), 0)
  await until(async () => (await composer().inputValue()) === '', 'the composer empties after sending')

  await composer().fill('Here is the pricing')
  await page
    .getByRole('main')
    .locator('input[type="file"]')
    .setInputFiles({
      name: 'pricing.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Updated pricing'),
    })
  await visible(page.getByRole('list', { name: 'Attachments' }).getByText('pricing.txt')).waitFor()
  await button(page.getByRole('main'), 'Send').click()
  const download = article(feed, 'Here is the pricing').getByRole('link', { name: /pricing\.txt/u })
  await download.waitFor()
  const file = await page.request.get(await download.getAttribute('href'))
  assert.equal(file.status(), 200)
  assert.equal(await file.text(), 'Updated pricing')

  await composer().fill('Are you there ')
  await button(page.getByRole('main'), 'Mention someone').click()
  await page.keyboard.type('eli')
  await page.getByRole('option', { name: /elisa/u }).click()
  assert.match(await composer().inputValue(), /^Are you there @elisa\s?$/u)
  await button(page.getByRole('main'), 'Send').click()
  await article(feed, 'Are you there @elisa').waitFor()
  await composer().fill('Asking @nobody')
  await button(page.getByRole('main'), 'Send').click()
  await visible(page.getByText('@nobody does not match anyone in this channel.', { exact: true })).waitFor()

  await composer().fill('Reminder for tomorrow')
  await button(page.getByRole('main'), 'Schedule message').click()
  await visible(page.getByLabel('Send date and time')).waitFor()
  await button(page.getByRole('main'), 'Confirm scheduled message').click()
  await toast(page, 'Message scheduled').waitFor()
  await until(async () => (await composer().inputValue()) === '', 'the composer empties after scheduling')
  await page.goto('/spaces/internal/scheduled')
  const schedule = article(page, 'Reminder for tomorrow')
  await schedule.waitFor()
  await button(schedule, 'Edit scheduled message').click()
  const reschedule = page.getByRole('dialog', { name: 'Edit scheduled message in #general' })
  await reschedule.getByLabel('Message').fill('Reminder for tomorrow edited')
  await reschedule.getByLabel('Repeat').selectOption('1d')
  await button(reschedule, 'Save').click()
  await reschedule.waitFor({ state: 'hidden' })
  const changed = article(page, 'Reminder for tomorrow edited')
  await changed.getByText('Every day').waitFor()
  await button(changed, 'Cancel send').click()
  await button(page.getByRole('dialog'), 'Cancel send').click()
  await changed.waitFor({ state: 'detached' })
  await page.goto('/spaces/internal/c/general')

  const planned = article(feed, 'Plan the release')
  await planned.hover()
  await button(planned, 'More actions').click()
  await page.getByRole('menuitem', { name: 'Edit message' }).click()
  const edit = page.getByRole('dialog', { name: 'Edit message' })
  await described(page, edit.getByLabel('Message text'), 'Read by the whole Team')
  await edit.getByLabel('Message text').fill('Plan the release on Friday')
  await button(edit, 'Save').click()
  await edit.waitFor({ state: 'hidden' })
  const edited = article(feed, 'Plan the release on Friday')
  await edited.getByText('edited', { exact: true }).waitFor()
  await edited.hover()
  await button(edited, 'Add reaction').click()
  await button(page, 'Approve').click()
  await button(edited, 'Approve · 1').waitFor()
  assert.equal(await button(edited, 'Approve · 1').getAttribute('aria-pressed'), 'true')
  await button(edited, 'Approve · 1').click()
  await button(edited, 'Approve · 1').waitFor({ state: 'detached' })

  const main = visible(page.getByRole('main'))
  const summary = page.getByRole('complementary', { name: 'Channel summary' })
  const closed = await main.boundingBox()
  assert.equal(await summary.count(), 0)
  await visible(button(page, 'People and agents in the channel')).waitFor()
  await edited.hover()
  await button(edited, 'Reply').click()
  await page.waitForURL(threadUrl('/spaces/internal/c/general'))
  await visible(panel).waitFor()
  const beside = await panel.boundingBox()
  assert.equal(beside.x + beside.width, 1440)
  const narrowed = await main.boundingBox()
  assert.equal(narrowed.width, closed.width - beside.width)
  await summary.waitFor({ state: 'hidden' })
  const root = new URL(page.url()).pathname.split('/').at(-1)
  await panel.getByRole('textbox', { name: 'Reply in the conversation…' }).fill('Confirmed for Friday')
  await button(panel, 'Send').click()
  await panel.getByRole('article').filter({ hasText: 'Confirmed for Friday' }).waitFor()
  const replies = visible(edited.getByRole('link', { name: /1 reply/u }))
  await replies.waitFor()
  await visible(page.getByRole('link', { name: 'Close conversation' })).click()
  await page.waitForURL((url) => url.pathname === '/spaces/internal/c/general')
  await panel.waitFor({ state: 'hidden' })
  assert.deepEqual(await main.boundingBox(), closed)
  assert.equal(await summary.count(), 0)
  await visible(button(page, 'People and agents in the channel')).waitFor()
  await replies.focus()
  await replies.press('Enter')
  await page.waitForURL((url) => url.pathname === `/spaces/internal/c/general/conversation/${root}`)
  await panel.getByText('Confirmed for Friday').waitFor()
  await visible(panel.getByRole('heading', { level: 2 })).focus()
  await page.keyboard.press('Escape')
  await page.waitForURL((url) => url.pathname === '/spaces/internal/c/general')
  await page.waitForFunction((id) => document.activeElement?.dataset.threadLink === id, root)

  await page.goto(`/spaces/internal/c/general/conversation/${root}?find=Frida`)
  assert.equal(await panel.getByRole('searchbox', { name: 'Search in conversation' }).inputValue(), 'Frida')
  await panel.locator('mark').filter({ hasText: 'Frida' }).first().waitFor()
  await page.goto('/spaces/internal/c/general')

  process.env.BOARD_URL = app.boardUrl
  const elisa = board({}).as('elisa')
  await Array.fromAsync({ length: 55 }, async (_, index) => await elisa.post('general', { text: `History ${index}`, noSync: true }))
  await page.reload()
  await article(feed, 'History 54').waitFor()
  const loaded = await feed.getByRole('article').count()
  assert.equal(loaded, 50)
  await until(async () => await feed.evaluate((node) => node.scrollTop > 0), 'the feed starts at the newest message')
  await feed.hover()
  await page.mouse.wheel(0, -100_000)
  await until(async () => await feed.evaluate((node) => node.scrollTop === 0), 'the feed scrolls to the top')
  const oldest = feed.getByRole('article').first()
  const marker = await oldest.getAttribute('data-message-id')
  const before = await oldest.evaluate((node) => node.getBoundingClientRect().top)
  const hint = await watchFor(page, '[data-pending]')
  await visible(page.getByRole('link', { name: 'Load earlier messages' })).click()
  await page.waitForURL((url) => url.searchParams.get('pages') === '2')
  await page.waitForFunction((count) => document.querySelectorAll('[aria-label="Messages in #general"] article').length > count, loaded)
  assert.equal(await hint(), true, 'the link shows that the older page is loading')
  const after = await feed.locator(`[data-message-id="${marker}"]`).evaluate((node) => node.getBoundingClientRect().top)
  assert.ok(Math.abs(after - before) < 4, `the oldest row stays in place (${before} → ${after})`)
  await article(feed, 'Plan the release on Friday').waitFor()
  await page.getByRole('link', { name: 'Load earlier messages' }).waitFor({ state: 'detached' })
  const deep = await feed.getByRole('article').count()

  const older = article(feed, 'History 3')
  await older.hover()
  await button(older, 'Reply').click()
  await page.waitForURL((url) => threadUrl('/spaces/internal/c/general')(url) && url.searchParams.get('pages') === '2')
  await panel.getByText('History 3').first().waitFor()
  assert.equal(await feed.getByRole('article').count(), deep)
  await visible(page.getByRole('link', { name: 'Close conversation' })).click()
  await page.waitForURL((url) => url.pathname === '/spaces/internal/c/general' && url.searchParams.get('pages') === '2')
  assert.equal(await feed.getByRole('article').count(), deep)

  assert.deepEqual(app.errors, [])
})
